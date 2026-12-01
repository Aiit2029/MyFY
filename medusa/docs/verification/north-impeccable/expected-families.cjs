const assert = require('node:assert/strict')

const expected = {
  pendant: {
    'nordic-lotus-flower-design-pendant-lamp': 89,
    'feranox-pendant-light-stacked-disc-design-pendant-modern-style-for-dining-room': 85,
    'stonea-milk-glass-pendant-light-for-modern-interior-spaces': 59,
    'lava-swag-pendant-lamp-4enljnnw': 124,
    'molten-form-pendant-light': 74,
    'danish-design-pendant-light-nordic-scandinavian-multi-color-design-for-dining-and-living-room': 140.39,
  },
  ceiling: {
    'torvella-round-ceiling-light-sculptural-disc-flush-mount-modern-natural-bedroom-lighting': 150,
    'fluxo-adjustable-multi-head-ceiling-lamp-for-living-room-or-dining-area': 110,
  },
  wall: {'swivel-arm-contemporary-metal-wall-light': 119},
  table: {
    'small-orra-glass-table-lamp-baya': 102,
    'lazy-dog-sculpture-geometric-iron-design-modern-home-decor-for-living-rooms-and-offices': 67,
  },
}

function verifyFamilies(families) {
  const names = families.map(family=>new URL(family.route,'http://127.0.0.1:4818').searchParams.get('category'))
  assert.deepEqual([...names].sort(),Object.keys(expected).sort(),'All four distinct category routes must be reached')
  for(const [index,family] of families.entries()) {
    const name = names[index]
    assert.equal(family.products.length,family.prices.length,`${name}: missing price for a product`)
    assert.equal(new Set(family.products).size,family.products.length,`${name}: duplicate product card`)
    const actual = Object.fromEntries(family.products.map((handle,position)=>[handle,family.prices[position]]))
    const unwanted = family.products.filter(handle=>!Object.hasOwn(expected[name],handle))
    assert.deepEqual(unwanted,[],`${name}: unexpected products: ${unwanted.join(', ')}`)
    assert.deepEqual(actual,expected[name],`${name}: expected exact public handles and USD amounts`)
  }
}

module.exports = {expected,verifyFamilies}
