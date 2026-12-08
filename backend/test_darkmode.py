"""Dark mode version: worked-out colours, readable text, overrides and the exports."""
import base64
import io
import unittest
from zipfile import ZipFile

from app.darkmode import contrast, dark_colours, luminance
from app.main import package_layout, validated
from reconstruct import export


def layout(background='#ffffff', **page):
    return validated({'version': 1, 'background': background, 'viewport': {'width': 800, 'height': 600}, 'dark_mode': True, **page, 'elements': [
        {'id': 'card', 'type': 'container', 'x': 20, 'y': 20, 'width': 400, 'height': 300, 'background': '#f8fafc', 'border': '#e2e8f0'},
        {'id': 'title', 'type': 'text', 'x': 40, 'y': 40, 'width': 200, 'height': 30, 'text': 'Welcome back', 'color': '#0f172a', 'font_size': 26, 'parent_id': 'card'},
        {'id': 'hint', 'type': 'text', 'x': 40, 'y': 90, 'width': 200, 'height': 16, 'text': 'Muted help text', 'color': '#94a3b8', 'font_size': 13},
        {'id': 'cta', 'type': 'button', 'x': 40, 'y': 200, 'width': 160, 'height': 44, 'text': 'Sign in', 'background': '#2563eb', 'border': '#2563eb', 'color': '#ffffff'},
        {'id': 'email', 'type': 'input', 'x': 40, 'y': 140, 'width': 300, 'height': 40, 'placeholder': 'Email', 'background': '#ffffff', 'border': '#cbd5e1', 'color': '#64748b'},
    ]})


class DarkModeTests(unittest.TestCase):
    def test_light_design_turns_dark_and_text_stays_readable(self):
        colours = dark_colours(layout())
        self.assertLess(luminance(colours['page']), 0.03)
        card = colours['elements']['card']['background']
        self.assertGreater(luminance(card), luminance(colours['page']))  # A card stays raised: lighter than the page.
        self.assertGreaterEqual(contrast(colours['elements']['title']['color'], card), 3)
        self.assertGreaterEqual(contrast(colours['elements']['hint']['color'], card), 4.5)  # Small text needs 4.5:1.
        email = colours['elements']['email']
        self.assertGreaterEqual(contrast(email['color'], email['background']), 4.5)
        self.assertEqual(colours['elements']['cta'], {'background': '#2563eb', 'border': '#2563eb', 'color': '#ffffff'})  # Brand colour kept.

    def test_already_dark_design_keeps_its_colours(self):
        colours = dark_colours(layout('#0f172a'))
        self.assertTrue(colours['already_dark'])
        self.assertEqual(colours['page'], '#0f172a')
        self.assertEqual(colours['elements']['card']['background'], '#f8fafc')

    def test_user_colours_win(self):
        page = layout(dark_background='#101010')
        page['elements'][1]['dark_color'] = '#ffcc00'
        colours = dark_colours(validated(page))
        self.assertEqual(colours['page'], '#101010')
        self.assertEqual(colours['elements']['title']['color'], '#ffcc00')

    def test_exports(self):
        page = layout()
        css = export(page)[1]
        self.assertIn(':root{color-scheme:light dark}\n@media (prefers-color-scheme: dark){', css)
        self.assertIn('#email::placeholder{color:', css.split('@media')[1])
        off = dict(page, dark_mode=False)
        self.assertNotIn('prefers-color-scheme', export(off)[1])
        result = package_layout(page, only='tailwind')
        with ZipFile(io.BytesIO(base64.b64decode(result['exports']['tailwind']))) as archive:
            self.assertIn('dark:text-[', archive.read('src/classes.ts').decode())
            self.assertIn('@media (prefers-color-scheme: dark){body{background:', archive.read('src/styles.css').decode())
        preview = package_layout(page, include_exports=False)
        self.assertIn('title', preview['dark']['elements'])
        self.assertNotIn('dark', package_layout(off, include_exports=False))


if __name__ == '__main__':
    unittest.main()
