import concurrent.futures
import hashlib
import io
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

import requests
from bs4 import BeautifulSoup
from PIL import Image


root = Path(__file__).resolve().parent
data = root / 'fixture'
store = json.loads((data / 'catalog.json').read_text(encoding='utf-8'))
folder = data / 'media'
folder.mkdir(exist_ok=True)
requested = list(store['home_media'])
for product in store['products']:
    gallery_limit = len(product['images']) if 'danish-design-pendant-light' in product['handle'] else 4
    requested.extend([product['thumbnail'], *(image['url'] for image in product['images'][:gallery_limit])])
first_by_path = {}
for url in requested:
    parts = urlsplit(url)
    if parts.scheme != 'https' or parts.netloc != 'cdn.shopify.com' or not re.fullmatch(r'/s/files/1/0704/2534/6105/files/[^/?#]+\.(?:jpe?g|png|avif|gif|webp)', parts.path, re.I):
        raise ValueError('Unknown catalog image origin or path')
    first_by_path.setdefault(parts.path, url)


def download(entry):
    path, url = entry
    name = hashlib.sha256(path.encode()).hexdigest()[:24] + Path(path).suffix.lower()
    dest = folder / name
    if not dest.exists():
        with requests.get(url, allow_redirects=False, timeout=35, stream=True,
                          headers={'Accept': 'image/*', 'User-Agent': 'North-local-preview/public-product-image'}) as response:
            if response.status_code != 200 or not response.headers.get('Content-Type', '').startswith('image/'):
                raise ValueError(f'No publicly readable image: {name}')
            content = bytearray()
            for chunk in response.iter_content(65536):
                content.extend(chunk)
                if len(content) > 12 * 1024 * 1024:
                    raise ValueError('Unexpected image size')
            with Image.open(io.BytesIO(content)) as image:
                image.verify()
            dest.write_bytes(content)
    with Image.open(dest) as image:
        width, height = image.size
        mime = Image.MIME.get(image.format)
    return path, {'file': name, 'mime': mime, 'width': width, 'height': height, 'bytes': dest.stat().st_size,
                  'sha256': hashlib.sha256(dest.read_bytes()).hexdigest()}


with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    media = dict(pool.map(download, first_by_path.items()))
(data / 'media-map.json').write_text(json.dumps(media, indent=2), encoding='utf-8')
if '--media-only' in sys.argv:
    print('Media snapshot:', len(media), 'known real product photos;', sum(image['bytes'] for image in media.values()) // 1024, 'KiB; previous price verification retained')
    raise SystemExit(0)
catalog_url = 'https://north.forlz.com/us/store'
response = requests.get(catalog_url, headers={'Accept': 'text/html'}, allow_redirects=False, timeout=30)
if response.status_code != 200:
    raise ValueError('Could not verify current display prices')
page = BeautifulSoup(response.content, 'html.parser')
public_prices = {}
for card in page.select('[data-testid="product-wrapper"]'):
    anchor = card if card.name == 'a' else card.find_parent('a')
    amount = re.search(r'\$([\d,]+\.\d\d)', card.get_text(' ', strip=True))
    if anchor and amount and re.fullmatch(r'/us/products/[a-z0-9-]+', anchor['href']):
        public_prices[anchor['href'].split('/')[-1]] = float(amount.group(1).replace(',', ''))
fixture_prices = {product['handle']: min(variant['calculated_price']['calculated_amount'] for variant in product['variants']) for product in store['products']}
if public_prices != fixture_prices:
    raise ValueError('Public listing prices changed or fixture incomplete; re-collect before acceptance')
verified = {'verified_at': datetime.now(timezone.utc).isoformat(), 'source': catalog_url,
            'currency': 'USD', 'matched_products': len(public_prices), 'displayed_from_prices': public_prices}
(data / 'verified-prices.json').write_text(json.dumps(verified, indent=2), encoding='utf-8')
print('Public prices match:', len(public_prices), '/', len(fixture_prices), '; real image cache:', len(media), 'images,',
      sum(image['bytes'] for image in media.values()) // 1024, 'KiB')
