// Gmail -> Card Tracker: eBay "Your order is confirmed" emails (COMPARE ONLY; adds nothing to your cards).
// Add this as a second file in the same Apps Script project as gmail-forwarder.gs; it uses the same APP_KEY property.
// Setup (once): pick `setupPurchases` in the function dropdown -> Run.
// Only the part from "Your order details" to the order total is sent, so your name and address stay in Gmail.

const PURCHASE_API = 'https://card-app.maxcsolomon.workers.dev/purchase-email';

function setupPurchases() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'processPurchases').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('processPurchases').timeBased().everyMinutes(10).create();
  processPurchases();
}

function processPurchases() {
  const props = PropertiesService.getScriptProperties();
  const key = props.getProperty('APP_KEY');
  if (!key) throw new Error('Add APP_KEY under Project Settings -> Script properties first.');
  const sent = JSON.parse(props.getProperty('purchaseSent') || '[]');   // message IDs; labels would hide new mail in a threaded conversation
  for (const thread of GmailApp.search('from:ebay@ebay.com subject:"order is confirmed" newer_than:7d', 0, 30)) {
    for (const msg of thread.getMessages()) {
      const id = msg.getId();
      if (sent.indexOf(id) !== -1 || msg.getFrom().indexOf('ebay@ebay.com') === -1) continue;
      const body = msg.getPlainBody();
      const start = body.indexOf('Your order details'), total = body.indexOf('Total charged', start);
      // If eBay's layout changes, send nothing rather than risk sending the address
      const text = start === -1 ? '' : body.slice(start, total === -1 ? undefined : total + 150);
      if (!text || /ship to/i.test(text)) { Logger.log('Unexpected layout, skipped: ' + msg.getSubject()); continue; }
      const res = UrlFetchApp.fetch(PURCHASE_API, { method: 'post', contentType: 'application/json', headers: { 'X-App-Key': key }, muteHttpExceptions: true,
        payload: JSON.stringify({ id: id, date: Utilities.formatDate(msg.getDate(), 'America/New_York', 'yyyy-MM-dd'), text: text }) });
      Logger.log(res.getResponseCode() + ' ' + res.getContentText());
      if (res.getResponseCode() === 200) sent.push(id);
      props.setProperty('purchaseSent', JSON.stringify(sent.slice(-200)));
    }
  }
}
