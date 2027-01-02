// The watch list call reports auctions as 'Auction'; Buy It Now must never count as one.
import assert from 'node:assert';
import { fetchWatchlistFromEbay } from '../worker/ebay-watchlist.js';

const item = (id, type) => `<Item><ItemID>${id}</ItemID><ListingType>${type}</ListingType><ListingDetails><EndTime>2099-01-01T00:00:00.000Z</EndTime></ListingDetails></Item>`;
globalThis.fetch = async () => new Response(`<Ack>Success</Ack><WatchList>${item(1, 'Auction')}${item(2, 'Chinese')}${item(3, 'FixedPriceItem')}${item(4, 'StoreInventory')}</WatchList>`);

const { items } = await fetchWatchlistFromEbay({ CACHE: { get: async k => (k === 'ebay_access_token' ? 't' : null) } });
assert.deepEqual(items.map(i => i.isAuction), [true, true, false, false]);
console.log('watchlist auction test passed');
