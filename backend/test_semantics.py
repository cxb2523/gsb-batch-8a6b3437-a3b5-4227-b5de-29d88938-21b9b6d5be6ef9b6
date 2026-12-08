"""Semantic markup: headings, paragraphs, menu links and lists in the exports."""
import base64
import io
import unittest
from zipfile import ZipFile

from app.main import package_layout, validated
from app.semantics import structure
from reconstruct import export


def text(identity, words, x, y, size, weight=400, **extra):
    return {'id': identity, 'type': 'text', 'x': x, 'y': y, 'width': 12 * len(words), 'height': size * 1.2,
            'text': words, 'font_size': size, 'font_weight': weight, **extra}


def page(elements):
    return validated({'version': 1, 'background': '#ffffff', 'viewport': {'width': 1200, 'height': 800}, 'elements': elements})


class SemanticTests(unittest.TestCase):
    def setUp(self):
        self.layout = page([
            text('brand', 'Acme', 40, 30, 22, 700),
            text('l1', 'Pricing', 500, 33, 15), text('l2', 'Docs', 600, 33, 15), text('l3', 'Sign in', 680, 33, 15),
            text('hero', 'Build something useful', 40, 140, 44, 700),
            text('lede', 'Plan your week and keep every task in one place.', 40, 210, 16),
            text('price', '$49', 40, 300, 34, 700),
            text('body', 'Small print', 40, 400, 14),
            *[{'id': f'card{i}', 'type': 'container', 'x': 40 + 260 * i, 'y': 480, 'width': 240, 'height': 200} for i in range(3)],
            *[text(f'title{i}', 'Plan name', 60 + 260 * i, 500, 18, 700, parent_id=f'card{i}') for i in range(3)],
        ])

    def test_tags(self):
        tags, nodes = structure(self.layout)
        self.assertEqual(tags['hero'], 'h1')
        self.assertEqual(tags['lede'], 'p')
        self.assertEqual(tags['price'], 'div')   # numbers are values, not headings
        self.assertEqual(tags['brand'], 'div')   # the name beside a menu is a brand
        self.assertEqual([tags[i] for i in ('l1', 'l2', 'l3')], ['a', 'a', 'a'])
        groups = [n for n in nodes if 'group' in n]
        self.assertEqual([g['group'] for g in groups], ['nav', 'list'])
        self.assertEqual(groups[1]['items'][0], ['card0', 'title0'])  # each list item keeps its contents

    def test_html_and_react_exports(self):
        document, css = export(self.layout)
        for fragment in ('<h1 id="hero">', '<p id="lede">', '<nav class="sw-group" aria-label="Main"><ul class="sw-group"><li><a id="l1" href="#">Pricing</a></li>',
                         '<ul class="sw-group"><li><div id="card0" aria-hidden="true"></div><h3 id="title0">'):
            self.assertIn(fragment, document)
        self.assertIn('.sw-group,.sw-group>li{display:contents}', css)
        result = package_layout(self.layout)
        for kind in ('react', 'tailwind'):
            files = ZipFile(io.BytesIO(base64.b64decode(result['exports'][kind])))
            self.assertIn('"hero": "h1"', files.read('src/structure.json').decode())
            self.assertIn('aria-label="Main"', files.read('src/App.tsx').decode())

    def test_user_choice_wins(self):
        self.layout['elements'][4]['tag'] = 'h2'
        self.assertEqual(structure(page(self.layout['elements']))[0]['hero'], 'h2')


if __name__ == '__main__':
    unittest.main()
