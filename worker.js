// ── worker.js — entry point: router + imports
import { handlePurchaseEmail } from './worker/purchase-email.js';
import { handleEbayDeletion } from './worker/ebay-deletion.js';
import { notifyCronFailure, handleDailyStats, sendDailyStatsNotification, handleTestPromotions, handleSbDataGet, handleSbDataPost, handleRateLimitCheck, handleMarketplaceInsightsTest } from './worker/misc.js';
import { handleAuthUrl, handleCallback, handleWatchlist, handleSaveTitle, handleAddToWatch, handleRemoveFromWatch, refreshWatchlistCache } from './worker/ebay-watchlist.js';
import { reconcileListingTags } from './worker/ebay-selling.js';
import {
  checkPlayerSearches, checkNightlySearches, sendPlayerDigestNotification, clearPlayerDigests,
  handlePlayerDigestJson, handleSearchAlertsGet, handleSearchAlertsPost,
  handleMarkSeen, handleMarkSeenUrls, handleRunSearch
} from './worker/search-alerts.js';
import {
  handleScan, handleScanBatch, handleCardMetaAll, handleCardMetaPost, handleCardMetaInHandAll,
  handleComcPulledAll, handleComcPulledPost, handleComcPulledInvalidateScans,
  handleCardImage,
  handleCardEstAll, handleCardEstPost
} from './worker/cardmeta.js';
import { handleScanIndexVersion, handleScanIndexGet, handleScanIndexRebuild, handleScanIndexUpdate } from './worker/scan-index.js';
import { handleEbayPublish, handleEbayListingStatus, handleEbayFeePreview, handleEbayDiscard } from './worker/ebay-publish.js';
import { handleListingStats, collectListingStats } from './worker/listing-stats.js';
import { handleDrafts } from './worker/drafts.js';
import { handleWatchPlayers } from './worker/watch-players.js';
import { lotSaleInfo } from './worker/lots.js';
import { handleLotPublish, handleLotFeePreview, handleLotImageUpload, handleLotImage } from './worker/lot-publish.js';
import { handleEbayMyListings, handleEbayListingDetail, handleEbayListingUpdate, handleEbayListingEnd } from './worker/ebay-listings.js';
import { handleCardDb, runCardSyncJobs, runBackupJob } from './worker/card-db.js';
import { handleWebPush } from './worker/web-push.js';
import { handleProspects } from './worker/prospects.js';
import { handleWatchSettings } from './worker/prospect-watch.js';
import { handleComcPicks } from './worker/comc-picks.js';
import { handleCenteringUpload, handleCenteringImage, handleCenteringSaved } from './worker/centering.js';
import { handleComcPrice, handleComcCheck } from './worker/comc-price.js';
import { handleComcCardLadder } from './worker/comc-cardladder.js';
import { handleTcgMatch, handleTcgPick, handleTcgHistory, handleTcgIndex, refreshTcgIndex } from './worker/tcg.js';



// ── Main router ───────────────────────────────────────────────────────────────
// Every address needs the app key except the ones listed here.
function isPublic(method, path) {
  if (path === '/ebay-account-deletion') return true;   // eBay calls it; signature-checked
  if (method !== 'GET' && method !== 'HEAD') return false;
  return path === '/callback'                            // eBay sign-in return; one-time state
    || path === '/comc-check'                            // price popup opened by the iPhone Shortcut
    || path.startsWith('/card-image/') || path.startsWith('/lot-image/'); // eBay loads listing photos
}

// The centering page opened by the Shortcut gets a pass for that one upload, for an hour.
async function hasCenteringPass(request, env, path) {
  const q = new URL(request.url).searchParams;
  const id = q.get('id') || '', pass = q.get('pass') || '';
  if (!/^[0-9a-f-]{36}$/.test(id) || !pass || q.has('comc')) return false;
  if (request.method === 'POST') {
    if (path !== '/centering-saved') return false;
    const body = await request.clone().json().catch(() => null);
    if (body?.id !== id || body.comc) return false; // only the card this upload was for
  } else if (path !== '/centering-img' && path !== '/centering-saved') return false;
  return (await env.CACHE.get(`centering:${id}:pass`)) === pass;
}

async function isAllowed(request, env, path) {
  if (env.APP_KEY && request.headers.get('X-App-Key') === env.APP_KEY) return true;
  if (await hasCenteringPass(request, env, path)) return true;
  // The price popup can't hold the key, so it gets a one-hour pass that only saves picks.
  const pass = request.headers.get('X-Pick-Token') || '';
  if (request.method !== 'POST' || path !== '/comc-picks' || !/^[0-9a-f-]{36}$/.test(pass)) return false;
  return !!(await env.CACHE.get(`pick-token:${pass}`));
}


export default {
  async scheduled(event, env, ctx) {
   try {
        if (event.cron === '*/15 * * * *') {
      // Watchlist cache stays on the 15-min cycle (its cache lasts 20 min); the rest runs every 30 min (:00 and :30)
      await refreshWatchlistCache(env);
      // TCGplayer price index: one category per run, and a failure here must not stop the jobs below
      ctx.waitUntil(refreshTcgIndex(env).catch(e => console.error('tcg index:', e.message)));
      if (new Date(event.scheduledTime).getUTCMinutes() % 30 === 0) {
        ctx.waitUntil(runCardSyncJobs(env));   // eBay sales + purchases into the card database
        ctx.waitUntil(collectListingStats(env).catch(e => console.error('listing stats:', e.message)));
        await reconcileListingTags(env);
      }
      return;
    }
    // Backup sheet: once a day at 7am Eastern (11:00 UTC; 6am during standard time)
    if (event.cron === '0 * * * *') {
      const h = new Date(event.scheduledTime).getUTCHours();
      if (h === 11) ctx.waitUntil(runBackupJob(env));
    }
    // At 10:00 UTC the hourly run follows the nightly one in the same job, so both
    // can add to a "Per search" group's list without overwriting each other
    if (event.cron === '0 10 * * *') {
      await checkNightlySearches(env);
      await checkPlayerSearches(env);
    } else if (!(event.cron === '0 * * * *' && new Date(event.scheduledTime).getUTCHours() === 10)) {
      await checkPlayerSearches(env);
    }
    if (event.cron === '0 13 * * *') {
      await sendDailyStatsNotification(env);
    }
    if (event.cron === '0 12 * * *') {
      await sendPlayerDigestNotification(env);
    }
    if (event.cron === '0 5 * * *') {
      await clearPlayerDigests(env);
    }
   } catch (e) {
     await notifyCronFailure(env, event.cron, e.message);
   }
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-App-Key',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: cors });
    }

    if (!isPublic(request.method, path) && !(await isAllowed(request, env, path))) {
      return new Response(JSON.stringify({ error: 'unauthorized' }), {
        status: 401, headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    if (path.startsWith('/card-image/')) return handleCardImage(request, env, cors);
    if (path.startsWith('/lot-image/')) return handleLotImage(request, env, cors);
    if (path === '/lot-image' && request.method === 'POST') return handleLotImageUpload(request, env, cors);
    if (path === '/drafts' || path === '/draft-save' || path === '/draft-delete') return handleDrafts(request, env, cors);
    if (path === '/lot-info') return new Response(JSON.stringify({ lot: await lotSaleInfo(env, url.searchParams.get('itemId') || '') }),
      { headers: { ...cors, 'Content-Type': 'application/json' } });
    if (path === '/ebay-lot-publish' && request.method === 'POST') return handleLotPublish(request, env, cors);
    if (path === '/ebay-lot-fee-preview' && request.method === 'POST') return handleLotFeePreview(request, env, cors);
    if (path === '/ebay-account-deletion') return handleEbayDeletion(request, env); // public: eBay calls it, signature-checked
    if (path === '/purchase-email') return handlePurchaseEmail(request, env, cors);
    if (path === '/auth-url' && request.method === 'GET') return handleAuthUrl(env, cors);
    if (path === '/callback') return handleCallback(request, env);
    if (path === '/watchlist') return handleWatchlist(request, env, cors);
    if (path === '/save-title') return handleSaveTitle(request, env, cors);
    if (path === '/test-promotions') return handleTestPromotions(env, cors);
    if (path === '/daily-stats') return handleDailyStats(env, cors);  
    if (path === '/watch-players' && request.method === 'GET') return handleWatchPlayers(env, cors);
    if (path === '/player-digest-json') return handlePlayerDigestJson(request, env, cors);
    if (path === '/prospect-watch-settings') return handleWatchSettings(request, env, cors);
    if (path === '/search-alerts' && request.method === 'GET') return handleSearchAlertsGet(env, cors);
    if (path === '/run-search' && request.method === 'POST') return handleRunSearch(request, env, cors);
    if (path === '/search-alerts' && request.method === 'POST') return handleSearchAlertsPost(request, env, cors);
    if (path === '/sb-data' && request.method === 'GET') return handleSbDataGet(env, cors);
    if (path === '/sb-data' && request.method === 'POST') return handleSbDataPost(request, env, cors);
    if (path === '/mark-seen' && request.method === 'POST') return handleMarkSeen(request, env, cors);
    if (path === '/mark-seen-urls' && request.method === 'POST') return handleMarkSeenUrls(request, env, cors);
    if (path === '/watch-add' && request.method === 'POST') return handleAddToWatch(request, env, cors);
    if (path === '/watch-remove' && request.method === 'POST') return handleRemoveFromWatch(request, env, cors);
    if (path === '/tcg-match' && request.method === 'POST') return handleTcgMatch(request, env, cors);
    if (path === '/tcg-history' && request.method === 'GET') return handleTcgHistory(new URL(request.url), env, cors);
    if (path === '/tcg-index' && request.method === 'GET') return handleTcgIndex(new URL(request.url), env, cors);
    if (path === '/comc-price' && request.method === 'POST') return handleComcPrice(request, env, cors);
    if (path === '/comc-check' && request.method === 'GET') return handleComcCheck(new URL(request.url), env);
    if (path === '/comc-cardladder' && request.method === 'POST') return handleComcCardLadder(request, env, cors);
    if ((path === '/comc-picks' || path === '/comc-picks/get') && request.method === 'POST') return handleComcPicks(path, request, env, cors);
    if (path === '/centering' && request.method === 'POST') return handleCenteringUpload(request, env, cors);
    if (path === '/centering-img' && request.method === 'GET') return handleCenteringImage(url, env, cors);
    if (path === '/centering-saved' && (request.method === 'GET' || request.method === 'POST')) return handleCenteringSaved(request, url, env, cors);
    if (path === '/tcg-pick' && request.method === 'POST') return handleTcgPick(request, env, cors);
    if (path === '/scan' && request.method === 'GET') return handleScan(request, env, cors);
    if (path === '/scan-batch' && request.method === 'POST') return handleScanBatch(request, env, cors);
    if (path === '/card-meta-all' && request.method === 'GET') return handleCardMetaAll(env, cors);
    if (path === '/card-meta' && request.method === 'POST') return handleCardMetaPost(request, env, cors);
    if (path === '/card-est-all' && request.method === 'GET') return handleCardEstAll(env, cors);
    if (path === '/card-est' && request.method === 'POST') return handleCardEstPost(request, env, cors);
    if (path === '/card-meta-inhand-all' && request.method === 'GET') return handleCardMetaInHandAll(env, cors);
    if (path === '/comc-pulled-all' && request.method === 'GET') return handleComcPulledAll(env, cors);
    if (path === '/comc-pulled' && request.method === 'POST') return handleComcPulledPost(request, env, cors);
    if (path === '/comc-pulled-invalidate-scans' && request.method === 'GET') return handleComcPulledInvalidateScans(env, cors);
    if (path === '/ebay-publish' && request.method === 'POST') return handleEbayPublish(request, env, cors);
    if (path === '/scan-index-version' && request.method === 'GET') return handleScanIndexVersion(env, cors);
    if (path === '/scan-index' && request.method === 'GET') return handleScanIndexGet(env, cors);
    if (path === '/scan-index-rebuild' && request.method === 'POST') return handleScanIndexRebuild(request, env, cors);
    if (path === '/scan-index-update' && request.method === 'POST') return handleScanIndexUpdate(request, env, cors);
    if (path === '/ebay-fee-preview' && request.method === 'POST') return handleEbayFeePreview(request, env, cors);
    if (path === '/ebay-discard' && request.method === 'POST') return handleEbayDiscard(request, env, cors);
    if (path === '/ebay-listing-status' && request.method === 'GET') return handleEbayListingStatus(request, env, cors);
    if (path === '/listing-stats' && request.method === 'GET') return handleListingStats(request, env, cors);
    if (path === '/ebay-my-listings' && request.method === 'GET') return handleEbayMyListings(request, env, cors);
    if (path === '/ebay-listing-detail' && request.method === 'GET') return handleEbayListingDetail(request, env, cors);
    if (path === '/ebay-listing-update' && request.method === 'POST') return handleEbayListingUpdate(request, env, cors);
    if (path === '/ebay-listing-end' && request.method === 'POST') return handleEbayListingEnd(request, env, cors);
    if (path === '/rate-limit-check' && request.method === 'GET') return handleRateLimitCheck(env, cors);
    if (path === '/mi-test' && request.method === 'GET') return handleMarketplaceInsightsTest(env, cors);
    if (path.startsWith('/push-')) return handleWebPush(request, env, cors);
    const prospectRes = await handleProspects(request, env, cors);
    if (prospectRes) return prospectRes;
    const cardDbRes = await handleCardDb(request, env, cors);
    if (cardDbRes) return cardDbRes;
    return new Response('card-app worker running', { headers: cors });
  }
};
