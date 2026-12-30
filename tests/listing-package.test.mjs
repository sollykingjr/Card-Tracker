import assert from 'node:assert/strict';
import { handleEbayListingUpdate, packageForChange } from '../worker/ebay-listings.js';
const PWE = '254806132017', BUBBLE = '239080494017';

assert.equal(packageForChange(PWE, '123456789012').weight.value, 1);
assert.equal(packageForChange(PWE, 'LOT-123456789012', 4).weight.value, 2);
assert.equal(packageForChange(PWE, 'LOT-123456789012', 0), null);
assert.equal(packageForChange('999', '1'), null);

// A Seller Hub listing switched from bubble mailer to PWE, through the real handler with eBay faked
async function revise(title) {
  let sent = '';
  globalThis.fetch = async (url, opt = {}) => {
    const call = opt.headers && opt.headers['X-EBAY-API-CALL-NAME'];
    if (call === 'GetItem') return new Response(`<GetItemResponse><Ack>Success</Ack><Item><ItemID>1</ItemID><Title>${title}</Title><ListingType>FixedPriceItem</ListingType><SellingStatus><ListingStatus>Active</ListingStatus></SellingStatus></Item></GetItemResponse>`);
    if (call === 'ReviseItem') { sent = opt.body; return new Response('<ReviseItemResponse><Ack>Success</Ack></ReviseItemResponse>'); }
    return new Response(JSON.stringify({ access_token: 't', expires_in: 7200, offers: [] }), { headers: { 'Content-Type': 'application/json' } });
  };
  const kv = { get: async k => /refresh/i.test(k) ? 'r' : null, put: async () => {}, delete: async () => {} };
  const req = new Request('https://x/', { method: 'POST', body: JSON.stringify({ listingId: '1', changes: { shippingPolicyId: PWE } }) });
  const res = await handleEbayListingUpdate(req, { CACHE: kv, EBAY_CLIENT_ID: 'a', EBAY_CLIENT_SECRET: 'b' }, {});
  return { sent, body: await res.json() };
}
const one = await revise('Ryan Lindgren Young Guns');
assert.ok(one.body.ok, JSON.stringify(one.body));
assert.match(one.sent, new RegExp(`<ShippingProfileID>${PWE}<`));
assert.match(one.sent, /<WeightMajor unit="lbs">0<\/WeightMajor><WeightMinor unit="oz">1</);
const lot = await revise('Ryan Lindgren Card Lot (3)');
assert.doesNotMatch(lot.sent, /ShippingPackageDetails/);
assert.match(lot.body.warnings[0], /lot/);
console.log('listing package tests passed');
