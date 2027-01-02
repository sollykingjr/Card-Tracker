import { notify } from './web-push.js';
// ── misc.js — cron alerting, promotions test, search-builder data

export async function handleMarketplaceInsightsTest(env, cors) {
  const credentials = btoa(`${env.EBAY_CLIENT_ID}:${env.EBAY_CLIENT_SECRET}`);
  const tokenRes = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope%2Fbuy.marketplace.insights'
  });
  const tokenData = await tokenRes.json();
  if (!tokenData.access_token) {
    return new Response(JSON.stringify({ step: 'token', error: tokenData }), {
      status: 500, headers: { ...cors, 'Content-Type': 'application/json' }
    });
  }

  const searchRes = await fetch('https://api.ebay.com/buy/marketplace_insights/v1_beta/item_sales/search?q=topps%20chrome&category_ids=212&limit=5', {
    headers: {
      'Authorization': `Bearer ${tokenData.access_token}`,
      'X-EBAY-C-ENDUSERCTX': 'contextualLocation=country=US,zip=53703'
    }
  });
  const searchData = await searchRes.json();
  return new Response(JSON.stringify({ status: searchRes.status, data: searchData }, null, 2), {
    headers: { ...cors, 'Content-Type': 'application/json' }
  });
}

export async function handleRateLimitCheck(env, cors) {
  const credentials = btoa(`${env.EBAY_CLIENT_ID}:${env.EBAY_CLIENT_SECRET}`);
  const tokenRes = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope'
  });
  const tokenData = await tokenRes.json();
  if (!tokenData.access_token) {
    return new Response(JSON.stringify({ error: 'token fetch failed', detail: tokenData }), {
      status: 500, headers: { ...cors, 'Content-Type': 'application/json' }
    });
  }

  const rateRes = await fetch('https://api.ebay.com/developer/analytics/v1_beta/rate_limit/?api_context=buy', {
    headers: { 'Authorization': `Bearer ${tokenData.access_token}` }
  });
  const rateData = await rateRes.json();
  return new Response(JSON.stringify(rateData, null, 2), {
    headers: { ...cors, 'Content-Type': 'application/json' }
  });
}

export async function notifyCronFailure(env, jobName, message) {

  const throttleKey = `cron-failure-alert:${jobName}`;
  const alreadyAlerted = await env.CACHE.get(throttleKey);
  if (alreadyAlerted) return;
  await env.CACHE.put(throttleKey, '1', { expirationTtl: 21600 }); // 6 hours
  await notify(env, {
      title: `⚠️ Cron failure: ${jobName}`,
      message: message || 'Check Cloudflare Worker logs for details.'
        });
}

// ── [9] handleSbData ─────────────────────────────────────────────────────────
export async function handleSbDataGet(env, cors) {
  try {
    const saved = await env.CACHE.get('sb_saved_searches');
    const favs  = await env.CACHE.get('sb_fav_sellers');
    return new Response(JSON.stringify({
      savedSearches: saved ? JSON.parse(saved) : [],
      favSellers:    favs  ? JSON.parse(favs)  : ['dcsports87', 'comc_consignment'],
    }), { headers: { ...cors, 'Content-Type': 'application/json' } });
  } catch(e) {
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500, headers: { ...cors, 'Content-Type': 'application/json' }
    });
  }
}

export async function handleSbDataPost(request, env, cors) {
  try {
    const { savedSearches, favSellers } = await request.json();
    if (savedSearches !== undefined) {
      await env.CACHE.put('sb_saved_searches', JSON.stringify(savedSearches));
    }
    if (favSellers !== undefined) {
      await env.CACHE.put('sb_fav_sellers', JSON.stringify(favSellers));
    }
    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  } catch(e) {
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500, headers: { ...cors, 'Content-Type': 'application/json' }
    });
  }
}

// ── [10] handleTestPromotions ─────────────────────────────────────────────────
  export async function handleTestPromotions(env, cors) {
  const today = new Date().toLocaleString('en-CA', { timeZone: 'America/New_York' }).split(',')[0];
  const results = { date: today, transactions: [], matches: [] };

  // Fetch portfolio names
  const portfolioRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/12sNofzPwhb8uR68hT_bJNiLD2MrM0rdoQMPXGTlx2_s/values/Card%20Cost%20Tracker%20Final!H:H?key=AIzaSyCl43LqZrRJ-MlPkKiKjk51O2Aklv-T0RE`
  );
  const portfolioData = await portfolioRes.json();
  const portfolioNames = (portfolioData.values || []).flat().map(n => n.trim().toLowerCase()).filter(Boolean);
  results.portfolioCount = portfolioNames.length;

  // Fetch prospect names
  const sheetsRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/15pRN3ILeyfbPG2OMRxh0OUtqg6MZCaLMMjwf4yxDV74?key=AIzaSyCl43LqZrRJ-MlPkKiKjk51O2Aklv-T0RE`
  );
  const sheetsData = await sheetsRes.json();
  const tabNames = sheetsData.sheets.map(s => s.properties.title);

  const prospectNames = new Set();
  for (const tab of tabNames) {
    const tabRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/15pRN3ILeyfbPG2OMRxh0OUtqg6MZCaLMMjwf4yxDV74/values/${encodeURIComponent(tab)}!A:Z?key=AIzaSyCl43LqZrRJ-MlPkKiKjk51O2Aklv-T0RE`
    );
    const tabData = await tabRes.json();
    (tabData.values || []).forEach(row => {
      row.forEach(cell => {
        if (cell && cell.trim()) prospectNames.add(cell.trim().toLowerCase());
      });
    });
  }
  results.prospectCount = prospectNames.size;

  // Fetch transactions
  const apiUrl = `https://statsapi.mlb.com/api/v1/transactions?startDate=${today}&endDate=${today}&sportId=11`;
  const apiRes = await fetch(apiUrl);
  const apiData = await apiRes.json();
  const transactions = apiData.transactions || [];
  results.totalTransactions = transactions.length;

  for (const t of transactions) {
    const desc = t.description || '';
    const isPromotion = desc.includes('assigned to') || desc.includes('selected the contract of');
    if (!isPromotion) continue;

    results.transactions.push(desc);

    const playerName = t.person?.fullName || '';
    const playerLower = playerName.toLowerCase();

    const inPortfolio = portfolioNames.includes(playerLower);
    const inProspects = prospectNames.has(playerLower);

    if (inPortfolio && inProspects) {
      results.matches.push(playerName);
    }
  }

  return new Response(JSON.stringify(results, null, 2), {
    headers: { ...cors, 'Content-Type': 'application/json' }
  });
}
