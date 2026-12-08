"""Regressions for small controls, pill buttons, input fallback and schema-safe output."""
import io
import unittest
from unittest.mock import patch

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from app.layout import Layout
from app.main import app
from app.media import image_source
from reconstruct import reconstruct


def run(image, found):
    stream = io.BytesIO()
    image.save(stream, format='PNG')
    with patch('reconstruct.RapidOCR') as engine:
        engine.return_value.return_value = (found, None)
        return reconstruct(stream.getvalue())


class DetectionTests(unittest.TestCase):
    def test_small_labelled_button_stays_editable(self):
        image = Image.new('RGB', (300, 120), 'white')
        draw = ImageDraw.Draw(image)
        draw.rounded_rectangle((100, 40, 190, 76), radius=8, fill='#1d4ed8')
        result = run(image, [([[118, 50], [172, 50], [172, 66], [118, 66]], 'Sign in', .98)])
        buttons = [e for e in result['elements'] if e['type'] == 'button']
        self.assertEqual(len(buttons), 1)
        self.assertEqual(buttons[0]['text'], 'Sign in')
        self.assertNotIn('src', buttons[0])

    def test_tight_pill_button_is_not_dropped(self):
        image = Image.new('RGB', (300, 120), 'white')
        ImageDraw.Draw(image).rounded_rectangle((100, 44, 170, 74), radius=15, fill='#0f766e')
        result = run(image, [([[106, 48], [164, 48], [164, 70], [106, 70]], 'Buy now', .97)])
        self.assertEqual([e['type'] for e in result['elements']], ['button'])

    def test_unlabelled_small_box_is_not_an_input(self):
        image = Image.new('RGB', (300, 160), 'white')
        ImageDraw.Draw(image).rounded_rectangle((40, 40, 120, 100), radius=6, fill='#fde68a')
        result = run(image, [])
        self.assertEqual([e['type'] for e in result['elements']], ['container'])

    def test_output_is_schema_valid_and_has_confidence(self):
        image = Image.new('RGB', (200, 100), 'white')
        ImageDraw.Draw(image).text((2, 2), 'Edge', fill='black')
        # OCR boxes can poke outside the image or collapse to zero width.
        result = run(image, [([[-3, -2], [40, -2], [40, 14], [-3, 14]], 'Edge', .9),
                             ([[150, 50], [150.4, 50], [150.4, 60], [150, 60]], 'i', .5)])
        Layout.model_validate(result)
        self.assertTrue(all('confidence' in e for e in result['elements']))

    def test_large_image_source_keeps_size(self):
        noise = np.random.default_rng(1).integers(0, 255, (600, 900, 3), dtype=np.uint8)
        src = image_source(noise, limit=1_500_000)
        self.assertTrue(src.startswith('data:image/jpeg;base64,'))
        decoded = Image.open(io.BytesIO(__import__('base64').b64decode(src.split(',')[1])))
        self.assertEqual(decoded.size, (900, 600))

    def test_preview_render_skips_exports(self):
        layout = {'version': 1, 'viewport': {'width': 100, 'height': 50}, 'background': '#ffffff',
                  'elements': [{'id': 'a', 'type': 'text', 'x': 0, 'y': 0, 'width': 50, 'height': 20, 'text': 'Hi'}]}
        response = TestClient(app).post('/render?exports=false', json=layout)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['exports'], {})
        self.assertIn('Hi', response.json()['html'])


if __name__ == '__main__':
    unittest.main()


class StripReadingTests(unittest.TestCase):
    def test_large_images_are_read_in_strips_without_duplicates(self):
        from app import ocr
        lines = [(100, 130, 160, 'Header'), (40, 515, 545, 'On the strip seam'), (40, 900, 930, 'Footer')]

        class Engine:  # pretends to detect any line that falls inside the strip it is given
            calls = 0

            def __call__(self, image, use_cls=False):
                Engine.calls += 1
                top = Engine.offsets.pop(0)
                height = image.shape[0]
                out = []
                for x, y0, y1, text in lines:
                    a, b = max(y0, top), min(y1, top + height)
                    if b > a:
                        out.append(([[x, a - top], [x + 300, a - top], [x + 300, b - top], [x, b - top]], text, .9))
                return out, None

        rgb = np.zeros((1000, 1900, 3), dtype=np.uint8)
        width = rgb.shape[1]
        strip = max(ocr.OVERLAP * 3, ocr.PIXEL_BUDGET // width)
        Engine.offsets = list(range(0, rgb.shape[0] - ocr.OVERLAP, strip - ocr.OVERLAP))
        found = ocr.read_text(Engine(), rgb)
        self.assertGreater(Engine.calls, 1)
        self.assertEqual(sorted(text for _, text, _ in found), ['Footer', 'Header', 'On the strip seam'])
        seam = next(points for points, text, _ in found if text == 'On the strip seam')
        self.assertEqual((seam[0][1], seam[2][1]), (515, 545))


class ParagraphTests(unittest.TestCase):
    @staticmethod
    def line(text, x, y, width, height=18, size=15, colour='#333333'):
        return {'text': text, 'x': x, 'y': y, 'width': width, 'height': height, 'font_size': size, 'color': colour, 'confidence': .9}

    def test_wrapped_lines_become_one_paragraph(self):
        from app.paragraphs import merge_lines
        lines = [self.line('Plan your week and keep every task in one', 40, 100, 400),
                 self.line('place. Invite your team and start working', 40, 124, 396),
                 self.line('together today.', 40, 148, 130)]
        [paragraph] = merge_lines(lines)
        self.assertTrue(paragraph['wrap'])
        self.assertEqual(paragraph['text'], 'Plan your week and keep every task in one place. Invite your team and start working together today.')
        self.assertAlmostEqual(paragraph['line_height'], 24 / 15, places=1)
        self.assertEqual(paragraph['height'], 72)

    def test_heading_subtitle_and_short_list_items_stay_separate(self):
        from app.paragraphs import merge_lines
        heading = [self.line('Build something useful', 40, 40, 420, height=40, size=34),
                   self.line('Ideas become editable interfaces, fast.', 40, 92, 300)]
        self.assertEqual(len(merge_lines(heading)), 2)
        menu = [self.line('Overview', 40, 100, 70), self.line('Projects', 40, 124, 64), self.line('Settings', 40, 148, 66)]
        self.assertEqual(len(merge_lines(menu)), 3)
        # A short first line means the paragraph did not wrap there: these are two separate lines.
        unwrapped = [self.line('No credit card required.', 40, 100, 180), self.line('Cancel anytime, no questions asked.', 40, 124, 260)]
        self.assertEqual(len(merge_lines(unwrapped)), 2)

    def test_centred_paragraph_keeps_alignment(self):
        from app.paragraphs import merge_lines
        lines = [self.line('Everything you need to launch your next', 100, 100, 400),
                 self.line('idea, in one place.', 190, 124, 220)]
        [paragraph] = merge_lines(lines)
        self.assertEqual(paragraph['text_align'], 'center')


class FaintShapeTests(unittest.TestCase):
    def test_shadow_only_and_faint_cards(self):
        from PIL import ImageFilter
        from app.shapes import detect_shapes
        shadow = Image.new('RGB', (500, 360), 'white')
        draw = ImageDraw.Draw(shadow)
        draw.rounded_rectangle((50, 51, 450, 302), radius=14, fill='#cfcfcf')  # like box-shadow: 0 1px 4px
        shadow = shadow.filter(ImageFilter.GaussianBlur(4))
        ImageDraw.Draw(shadow).rounded_rectangle((50, 50, 450, 300), radius=14, fill='white')
        faint = Image.new('RGB', (500, 360), 'white')
        ImageDraw.Draw(faint).rounded_rectangle((50, 50, 450, 300), radius=14, fill='#f7f8fa')
        for name, image in (('shadow', shadow), ('faint fill', faint)):
            with self.subTest(name):
                boxes = detect_shapes(np.asarray(image), [])
                self.assertTrue(any(abs(b['x'] - 50) <= 6 and abs(b['width'] - 400) <= 12 and abs(b['height'] - 250) <= 12 for b in boxes), boxes)

    def test_divider_line_is_kept_but_card_edges_are_not(self):
        from app.shapes import detect_shapes
        image = Image.new('RGB', (600, 400), 'white')
        draw = ImageDraw.Draw(image)
        draw.line((40, 120, 560, 120), fill='#d1d5db', width=1)
        draw.rounded_rectangle((40, 200, 560, 360), radius=10, outline='#d1d5db', width=1)
        boxes = detect_shapes(np.asarray(image), [])
        dividers = [b for b in boxes if b.get('divider')]
        self.assertEqual(len(dividers), 1)
        self.assertEqual((dividers[0]['y'], dividers[0]['height']), (120, 1))
        layout = run(image, [])
        Layout.model_validate(layout)
        self.assertIn('container', [e['type'] for e in layout['elements'] if e['height'] <= 3])


class NamingTests(unittest.TestCase):
    def test_dark_theme_input_and_button(self):
        from reconstruct import classify
        page = '#0f172a'
        input_box = {'x': 20, 'y': 20, 'width': 300, 'height': 44, 'background': '#1e293b', 'border': '#334155', 'radius': 8, 'surround': page}
        placeholder = {'x': 34, 'y': 33, 'width': 110, 'height': 16, 'color': '#94a3b8'}
        self.assertEqual(classify(input_box, [(0, placeholder)])[0], 'input')
        button = {'x': 20, 'y': 80, 'width': 140, 'height': 44, 'background': '#f59e0b', 'border': '#f59e0b', 'radius': 8, 'surround': page}
        label = {'x': 60, 'y': 93, 'width': 60, 'height': 16, 'color': '#111827'}
        self.assertEqual(classify(button, [(0, label)])[0], 'button')

    def test_small_pill_tag_is_not_a_control(self):
        from reconstruct import classify
        tag = {'x': 20, 'y': 20, 'width': 220, 'height': 24, 'background': '#e5e7eb', 'border': '#e5e7eb', 'radius': 12, 'surround': '#f3f4f6'}
        self.assertEqual(classify(tag, [(0, {'x': 30, 'y': 25, 'width': 30, 'height': 13, 'color': '#1f2937'})])[0], 'container')

    def test_repeated_boxes_share_one_type(self):
        from reconstruct import agree_with_siblings
        boxes = [{'x': 20, 'y': 20 + 60 * i, 'width': 300, 'height': 44, 'background': '#ffffff'} for i in range(3)]
        kinds = agree_with_siblings(boxes, [('input', .8), ('input', .65), ('button', .55)])
        self.assertEqual([k for k, _ in kinds], ['input', 'input', 'input'])


class TextPlacementTests(unittest.TestCase):
    def test_missing_spaces_are_restored_from_word_gaps(self):
        from app.ocr import _restore_spaces
        image = Image.new('RGB', (400, 40), 'white')
        draw = ImageDraw.Draw(image)
        for x0, x1 in ((10, 70), (84, 140), (154, 220)):
            draw.rectangle((x0, 12, x1, 28), fill='black')  # three "words"
        words = iter(['Invite', 'your', 'team'])

        class Engine:
            def __call__(self, image, use_det=True, use_cls=False):
                return [[next(words), .9]], None

        points = [[8, 10], [224, 10], [224, 30], [8, 30]]
        self.assertEqual(_restore_spaces(Engine(), np.asarray(image), points, 'Inviteyourteam'), 'Invite your team')
        # Text that already has its spaces is left alone without reading again.
        self.assertEqual(_restore_spaces(None, np.asarray(image), points, 'Invite your team'), 'Invite your team')

    def test_text_box_is_placed_so_letters_land_on_the_ink(self):
        from app.typography import FONT_PATH, place_text, reference_font
        path = FONT_PATH[('sans-serif', 400)]
        font = reference_font(path, 20)
        left, top, _, _ = font.getbbox('Hello world')
        ascent, descent = font.getmetrics()
        placed = place_text({'x': 0, 'y': 0, 'width': 10, 'height': 10, 'text': 'Hello world', 'font_size': 20,
                             'font_family': 'sans-serif', 'font_weight': 400, 'ink': [100, 50, 104, 15]})
        self.assertEqual((placed['x'], placed['y']), (100 - left, 50 - top))
        self.assertEqual(placed['height'], ascent + descent)
        self.assertGreaterEqual(placed['width'], int(font.getlength('Hello world')))
