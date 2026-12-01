import concurrent.futures
import hashlib
import html
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit, urlunsplit

import requests
from bs4 import BeautifulSoup


ROOT = Path(__file__).resolve().parent
DATA = ROOT / 'fixture'
ORIGIN = 'https://north.forlz.com'
HOST = 'cdn.shopify.com'
MEDIA = re.compile(r'/s/files/1/0704/2534/6105/files/[^/?#]+\.(?:avif|gif|jpe?g|png|webp)', re.I)
HANDLE = re.compile(r'/us/products/([a-z0-9-]+)\Z')


def get_public(path):
    if path not in ('/us', '/us/store') and not HANDLE.fullmatch(path):
        raise ValueError('Only public product pages may be read')
    response = requests.get(ORIGIN + path, allow_redirects=False, timeout=35,
                            headers={'Accept': 'text/html', 'User-Agent': 'North-local-preview/public-catalog-snapshot'})
    if response.status_code != 200 or 'text/html' not in response.headers.get('Content-Type', ''):
        raise ValueError(f'Product page unavailable: {path}, {response.status_code}')
    return BeautifulSoup(response.content, 'html.parser')


def clean_image(raw):
    if not isinstance(raw, str):
        return None
    parts = urlsplit(raw)
    if parts.scheme != 'https' or parts.netloc != HOST or not MEDIA.fullmatch(parts.path):
        return None
    query = parse_qs(parts.query)
    allowed = {key: query[key][0] for key in ('v', 'width') if key in query and query[key][0].isdigit()}
    return urlunsplit(('https', HOST, parts.path, urlencode(allowed), ''))


def text(value):
    return value if isinstance(value, str) and not value.startswith('$') else ''


def description(value, fallback, stream):
    if isinstance(value, str) and re.fullmatch(r'\$[a-f0-9]+', value):
        match = re.search(r'(?:^|\n)' + value[1:] + r':T([a-f0-9]+),', stream)
        if match:
            size = int(match.group(1), 16)
            value = stream[match.end():].encode()[:size].decode('utf-8', 'replace')
    original = BeautifulSoup(text(value) or html.escape(fallback), 'html.parser')
    for child in original(['script', 'style', 'iframe', 'form', 'noscript', 'object', 'embed', 'svg']):
        child.decompose()
    for tag in list(original.find_all(True)):
        if tag.name not in {'p', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'strong', 'em', 'b', 'i', 'br', 'table', 'thead', 'tbody', 'tr', 'td', 'th'}:
            tag.unwrap()
        else:
            tag.attrs.clear()
    return str(original)[:70000]


def extract(index, route):
    doc = get_public(route)
    handle = HANDLE.fullmatch(route).group(1)
    schema = json.loads(doc.select_one('script[type="application/ld+json"]').get_text())
    stream = []
    for script in doc.select('script'):
        found = re.fullmatch(r'(?:self\.)?__next_f\.push\((.*)\);?', script.get_text(), re.S)
        if found:
            pair = json.loads(found.group(1))
            if len(pair) > 1 and isinstance(pair[1], str):
                stream.append(pair[1])
    stream = ''.join(stream)
    raw = None
    for match in re.finditer(r'"product":\{', stream):
        item = json.JSONDecoder().raw_decode(stream[match.end()-1:])[0]
        if item.get('handle') == handle:
            raw = item
            break
    if raw is None:
        raise ValueError(f'Missing public product presentation: {handle}')
    ident = f'preview_product_{index:02}'
    images = []
    by_original_id = {}
    for image in raw.get('images') or []:
        if not isinstance(image, dict) or not (url := clean_image(image.get('url'))):
            continue
        entry = {'id': f'{ident}_image_{len(images):03}', 'url': url, 'rank': len(images),
                 'metadata': {'alt': text((image.get('metadata') or {}).get('alt'))[:300]}}
        images.append(entry)
        by_original_id[image['id']] = entry
    urls = {image['url'] for image in images}
    options = []
    by_value_id = {}
    for option in raw.get('options') or []:
        if not isinstance(option, dict) or not text(option.get('title')):
            continue
        option_id = f'{ident}_option_{len(options)}'
        values = []
        for value in option.get('values') or []:
            if not isinstance(value, dict) or not text(value.get('value')):
                continue
            entry = {'id': f'{option_id}_value_{len(values)}', 'value': value['value'], 'option_id': option_id}
            values.append(entry)
            by_value_id[value['id']] = {**entry, 'option': {'id': option_id, 'title': option['title']}}
        options.append({'id': option_id, 'title': option['title'], 'values': values})
    variants = []
    for variant in raw.get('variants') or []:
        if not isinstance(variant, dict):
            continue
        price = variant.get('calculated_price') or {}
        if not isinstance(price, dict) or not isinstance(price.get('calculated_amount'), (int, float)):
            raise ValueError(f'Missing public price: {handle}')
        amount, currency = price['calculated_amount'], price.get('currency_code')
        if currency != 'usd' or amount < 0:
            raise ValueError(f'Unexpected public currency: {handle}')
        var_options = [by_value_id[value['id']] for value in variant.get('options') or [] if isinstance(value, dict) and value.get('id') in by_value_id]
        var_images = [{'id': by_original_id[image['id']]['id']} for image in variant.get('images') or [] if isinstance(image, dict) and image.get('id') in by_original_id]
        imported = ((variant.get('metadata') or {}).get('myfy_import') or {}).get('image_urls') or []
        matching = [url for image in imported if (url := clean_image(image)) in urls]
        variants.append({'id': f'{ident}_variant_{len(variants):03}', 'product_id': ident,
                         'title': text(variant.get('title')), 'options': var_options, 'images': var_images,
                         'thumbnail': clean_image(variant.get('thumbnail')), 'metadata': {'myfy_import': {'image_urls': matching}},
                         'allow_backorder': bool(variant.get('allow_backorder')), 'manage_inventory': bool(variant.get('manage_inventory')),
                         'calculated_price': {'currency_code': currency, 'calculated_amount': amount,
                                              'original_amount': price.get('original_amount', amount),
                                              'calculated_price': {'price_list_type': (price.get('calculated_price') or {}).get('price_list_type')}}})
    product = {'id': ident, 'handle': handle, 'title': text(raw['title']), 'subtitle': text(raw.get('subtitle')) or None,
               'description': description(raw.get('description'), schema.get('description', ''), stream), 'thumbnail': clean_image(raw.get('thumbnail')),
               'images': images, 'options': options, 'variants': variants, 'tags': [], 'metadata': {}, 'collection': None, 'type': None,
               'created_at': text(raw.get('created_at')), 'updated_at': text(raw.get('updated_at')), 'is_giftcard': False}
    if not (product['title'] and product['thumbnail'] and images and variants):
        raise ValueError(f'Incomplete public product presentation: {handle}')
    print(f'{index:02}: {handle[:55]} ({len(images)} photos, {len(variants)} variants)', flush=True)
    return product


def main():
    shop = get_public('/us/store')
    home = get_public('/us')
    routes = list(dict.fromkeys(anchor['href'] for anchor in shop.select('a[href]') if HANDLE.fullmatch(anchor['href'])))
    if not 1 <= len(routes) <= 24:
        raise ValueError('Unexpected catalog size; do not crawl additional pages')
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        products = list(pool.map(extract, range(1, len(routes)+1), routes))
    DATA.mkdir(exist_ok=True)
    rendered_media = [url for image in home.select('img[src]') if (url := clean_image(image['src']))]
    result = {'source': ORIGIN, 'collected_at': datetime.now(timezone.utc).isoformat(), 'public_pages': routes,
              'home_media': list(dict.fromkeys(rendered_media)), 'products': products}
    output = DATA / 'catalog.json'
    output.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print('PUBLIC SNAPSHOT:', len(products), 'products;', len(rendered_media), 'home photos;',
          format(output.stat().st_size, ','), 'bytes;', hashlib.sha256(output.read_bytes()).hexdigest()[:16])


if __name__ == '__main__':
    main()
