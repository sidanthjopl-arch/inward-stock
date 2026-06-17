/*****************************************************************
 *  WAREHOUSE INWARD ENTRY APP — BACKEND (Google Apps Script)
 *
 *  Handles:
 *   - User authentication & session management (CacheService)
 *   - Reading SKU + Image data from the published Product Master CSV
 *   - Writing inward entries into the Inward Google Sheet
 *   - Returning a logged-in user's last 10 inward entries
 *****************************************************************/

/*************  CONFIGURATION  *************/

// Product Master — published CSV (Column A = SKU, Column B = Image URL)
var PRODUCT_CSV_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vQMYiDx_noTYEQffm5508rXIcFyuHSecEKRlpVXGYIhmYWhWZgSRXsHLoOQTeuy7PG8D-7RF8Op-0Uq/pub?output=csv";

// Inward Sheet — the actual Spreadsheet ID we write rows into
var INWARD_SHEET_ID = "1k0Fs55M5evL1dQyqWwk5rSNWy74oEXV-0uteFM8xsO8";

// Session lifetime (seconds). 6 hours = 21600s (CacheService max TTL).
var SESSION_DURATION_SECONDS = 6 * 60 * 60;

// Authorized users. Server-side only — never sent to the browser.
// (See README for how to move this into Script Properties instead.)
var USERS = {
  "HARI":     "Hari@98957",
  "Aditya":   "Adi89877",
  "Panti":    "Panti656852",
  "Ravindra": "Ravi58978",
  "Surjit":   "Surjit55987",
  "Salman":   "Salman@989325",
  "Priya":    "Priya@56674",
  "Nikita":   "Nicks25778"
};

/*************  WEB APP ENTRY POINT  *************/

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Warehouse Inward Entry')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/*************  AUTHENTICATION  *************/

function generateToken_() {
  return Utilities.getUuid();
}

/**
 * Validates username/password and issues a session token on success.
 */
function authenticateUser(username, password) {
  username = (username || "").trim();
  password = (password || "");

  if (!username || !password) {
    return { success: false, message: "Please enter username and password." };
  }

  // Case-insensitive username match
  var matchedKey = null;
  for (var key in USERS) {
    if (key.toLowerCase() === username.toLowerCase()) {
      matchedKey = key;
      break;
    }
  }

  if (!matchedKey || USERS[matchedKey] !== password) {
    return { success: false, message: "Invalid username or password." };
  }

  var token = generateToken_();
  CacheService.getScriptCache().put('session_' + token, matchedKey, SESSION_DURATION_SECONDS);

  return { success: true, token: token, username: matchedKey };
}

/**
 * Checks whether a session token is still valid. Refreshes TTL if valid.
 */
function validateSession(token) {
  if (!token) return { valid: false };
  var cache = CacheService.getScriptCache();
  var username = cache.get('session_' + token);
  if (!username) return { valid: false };

  // Sliding expiration — refresh on activity
  cache.put('session_' + token, username, SESSION_DURATION_SECONDS);
  return { valid: true, username: username };
}

function logoutUser(token) {
  if (token) {
    CacheService.getScriptCache().remove('session_' + token);
  }
  return { success: true };
}

/**
 * Throws if the session is invalid. Returns the username if valid.
 * Every data-touching function below must call this first.
 */
function requireSession_(token) {
  var v = validateSession(token);
  if (!v.valid) {
    throw new Error("SESSION_EXPIRED");
  }
  return v.username;
}

/*************  PRODUCT MASTER (CSV)  *************/

/**
 * Minimal CSV parser that correctly handles quoted fields containing commas.
 */
function parseCsv_(text) {
  var rows = [];
  var row = [];
  var field = '';
  var inQuotes = false;

  for (var i = 0; i < text.length; i++) {
    var c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else { inQuotes = false; }
      } else {
        field += c;
      }
    } else {
      if (c === '"') { inQuotes = true; }
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\r') { /* skip */ }
      else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else { field += c; }
    }
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

/**
 * Returns the full product list as [{sku, image}, ...] from the
 * published Product Master CSV. Requires a valid session.
 */
function getProductList(token) {
  requireSession_(token);

  var resp = UrlFetchApp.fetch(PRODUCT_CSV_URL, { muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) {
    throw new Error("Unable to load Product Master sheet (HTTP " + resp.getResponseCode() + ").");
  }

  var rows = parseCsv_(resp.getContentText());
  var products = [];

  for (var i = 1; i < rows.length; i++) { // skip header row
    var r = rows[i];
    var sku = (r[0] || '').trim();
    var image = (r[1] || '').trim();
    if (sku) products.push({ sku: sku, image: image });
  }
  return products;
}

/*************  INWARD SHEET  *************/

function getInwardSheet_() {
  var ss = SpreadsheetApp.openById(INWARD_SHEET_ID);
  var sheet = ss.getSheets()[0]; // first sheet / gid=0
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['Timestamp', 'User Name', 'Bin Number', 'SKU', 'Quantity', 'Product Image URL']);
  }
  return sheet;
}

/**
 * Writes one inward entry row. Requires a valid session — the username
 * is taken from the server-side session, never trusted from the client.
 */
function submitInward(token, binNumber, sku, quantity, imageUrl) {
  var username = requireSession_(token);

  binNumber = (binNumber || '').trim();
  sku = (sku || '').trim();
  var qty = parseInt(quantity, 10);

  if (!binNumber) throw new Error("Bin Number is required.");
  if (!sku) throw new Error("SKU is required.");
  if (!qty || qty <= 0) throw new Error("Enter a valid quantity.");

  var sheet = getInwardSheet_();
  var timestamp = new Date();
  sheet.appendRow([timestamp, username, binNumber, sku, qty, imageUrl || '']);

  return { success: true, timestamp: timestamp.toString() };
}

/**
 * Returns the logged-in user's last 10 inward entries, most recent first.
 */
function getUserHistory(token) {
  var username = requireSession_(token);
  var sheet = getInwardSheet_();
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  // Scan only the most recent rows for performance on large sheets
  var numRows = Math.min(lastRow - 1, 500);
  var startRow = lastRow - numRows + 1;
  var data = sheet.getRange(startRow, 1, numRows, 6).getValues();

  var userRows = [];
  for (var i = data.length - 1; i >= 0; i--) {
    var r = data[i];
    if (String(r[1]) === username) {
      userRows.push({
        timestamp: Utilities.formatDate(new Date(r[0]), Session.getScriptTimeZone(), "dd-MMM-yyyy HH:mm"),
        binNumber: r[2],
        sku: r[3],
        quantity: r[4],
        image: r[5]
      });
      if (userRows.length >= 10) break;
    }
  }
  return userRows;
}
