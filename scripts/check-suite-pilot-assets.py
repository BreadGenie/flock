"""Check the unauthenticated pilot login's actual stylesheet/script responses."""
from html.parser import HTMLParser
from urllib.parse import urljoin
from urllib.request import urlopen

class Assets(HTMLParser):
    def __init__(self):
        super().__init__(); self.urls = {}

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'link' and attrs.get('rel') == 'stylesheet':
            self.urls[attrs['href']] = 'text/css'
        if tag == 'script' and attrs.get('src'):
            self.urls[attrs['src']] = 'javascript'

def main():
    base = 'http://127.0.0.1:18082/login'
    page = Assets(); page.feed(urlopen(base, timeout=10).read().decode())
    assert page.urls, 'Login has no stylesheet/script references'
    errors = []
    for path, content_type in page.urls.items():
        try:
            with urlopen(urljoin(base, path), timeout=10) as response:
                assert content_type in response.headers.get('Content-Type', ''), 'Wrong content type'
                assert response.read(), 'Empty asset'
        except Exception as error:
            errors.append(path + ': ' + str(error))
    if errors:
        raise SystemExit('\n'.join(errors))
    print('Login assets PASS:', len(page.urls), 'stylesheets/scripts')

if __name__ == '__main__': main()
