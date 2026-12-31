// ==UserScript==
// @name          Nepali GIS layers Beta
// @version       2027.01.01.001
// @author        kid4rm90s
// @description   Displays layers from Nepali GIS services in WME
// @include      /^https:\/\/(www|beta)\.waze\.com\/(?!user\/)(.{2,6}\/)?editor.*$/
// @exclude      /^https:\/\/(www|beta)\.waze\.com\/(.{2,6}\/)?editor\/sdk\/.*$/
// @run-at        document-end
// @namespace     https://greasyfork.org/en/users/1087400-kid4rm90s
// @license       MIT
// @grant         GM_xmlhttpRequest
// @grant         unsafeWindow
// @grant         GM_addStyle
// @grant         GM_getResourceText
// @require       https://greasyfork.org/scripts/560385/code/WazeToastr.js
// @require       https://update.greasyfork.org/scripts/516445/1480246/Make%20GM%20xhr%20more%20parallel%20again.js
// @require       https://update.greasyfork.org/scripts/565546/Preeti%20to%20Unicode%20Converter.js
// @require       https://update.greasyfork.org/scripts/524747/1980179/GeoKMLer.js
// @connect       geoserver.softwel.com.np
// @connect       admin.nationalgeoportal.gov.np
// @connect       greasyfork.org
// @connect       geonep.com.np
// @connect       gis.kathmandu.gov.np
// @connect       gis.dmgnepal.gov.np
// @connect       kid4rm90s.github.io
// @connect       docs.google.com
// @require       https://update.greasyfork.org/scripts/597539/WME%20Key%20Codes.js
// @require       https://cdn.jsdelivr.net/npm/pannellum@2.5.6/build/pannellum.js
// @resource      pannellumCss https://cdn.jsdelivr.net/npm/pannellum@2.5.6/build/pannellum.css
// @connect       githubusercontent.com
// @connect       raw.githubusercontent.com
// @connect       image-init.gallimap.com
// @downloadURL   https://raw.githubusercontent.com/kid4rm90s/Nepali-GIS-Layers/main/Beta-Nepali-GIS-layers.user.js
// @updateURL   https://raw.githubusercontent.com/kid4rm90s/Nepali-GIS-Layers/main/Beta-Nepali-GIS-layers.user.js

// ==/UserScript==

/*  Scripts modified from Czech WMS layers (https://greasyfork.org/en/scripts/35069-czech-wms-layers; https://greasyfork.org/en/scripts/34720-private-czech-wms-layers, https://greasyfork.org/en/scripts/28160)
orgianl authors: petrjanik, d2-mac, MajkiiTelini, and Croatian WMS layers (https://greasyfork.org/en/scripts/519676-croatian-wms-layers) author: JS55CT
The sidebar panel pattern (gradient header + category cards + per-category opacity slider + checkbox per layer)
and the WME CSS-variable theming are borrowed from the Croatian WMS layers script. */

/* global W */
/* global WazeToastr */
/* global OpenLayers */
/* global GeoKMLer */
/* global WMEKeyCodes */
/* global pannellum */
/* global preeti */
/* global getWmeSdk */
/**To Do* */
/*When you're ready, we can replace isNodePartial in WME EZRoad Mod beta.user.js (and W.map.getResolution() in Beta-Nepali-GIS-layers.user.js) right now — or wait until Jan 19, 2027 to do the full migration batch.*/
(function main() {
  ('use strict');
  const updateMessage =
'<strong>What is new</strong><br>' +
'- <strong>Postal codes:</strong> select a <em>segment</em> or a <em>venue</em> and an address card appears under its address fields, with the ward, postal code and two icon buttons - <em>copy</em> the address, and write it into the place <em>description</em>. Forest, river and canal places get no card, because a postal address means nothing for a natural feature. The code comes from the published government address sheet, matched to the ward the feature actually sits in. Switch between the 7-digit ward code and the 5-digit city code, and turn the sub-city and the <em>Province</em> suffix on or off, on the <em>Settings</em> tab.<br>';
  const scriptName = GM_info.script.name;
  const scriptVersion = GM_info.script.version;
  const downloadUrl = 'https://raw.githubusercontent.com/kid4rm90s/Nepali-GIS-Layers/main/Beta-Nepali-GIS-layers.user.js';
  const forumURL = 'https://greasyfork.org/scripts/521924-nepali-gis-layers/feedback'
  let wmeSDK;

  var WMSLayersTechSource = {};
  var W;
  var OL;
  var ZIndexes = {};
  var WMSLayerTogglers = {};
  var loadedGeoJSONLayers = [];
  var geoJsonLayerOffsets = {};
  var refreshShiftedLayersListHook = null;
  // Refresh callbacks of the collapsible group cards' "on/total" badges. They are
  // rebuilt with the panel and re-run whenever a layer's checkbox state changes.
  var categoryCountRefreshers = [];

  /* ==================================================================
     STORAGE KEY REGISTRY
     Every preference this script writes to localStorage is listed here,
     with the shape of its value, so the persistence surface can be read
     in one place instead of being searched for across 7000 lines.

     The values are the literal keys the script has always used, so an
     existing user's saved preferences are picked up unchanged. Each of
     these is still declared as its own named constant at its point of
     use (LMC_AUTO_STORAGE_KEY etc.), because the call sites read better
     with a name than with NPW_STORAGE.x - this table is the index.
     ================================================================== */
  var NPW_STORAGE = {
    shortcuts: '_wme_nepali_wms_shortcuts',      // { settingsKey: { raw, combo } }
    lmcAuto: '_wme_nepali_wms_lmc_auto',         // { enabled, autoRemove, viewFilter, wards[] }
    kmcAuto: '_wme_nepali_wms_kmc_auto',         // { enabledLayers{}, buildingAllWards, buildingWards[] }
    npGis: '_wme_nepali_wms_np_gis',             // { enabled, autoRemove, levels{} }
    master: '_wme_nepali_wms_master',            // 'true' | 'false' (bare string)
    opacity: '_wme_nepali_wms_opacity',          // { categoryName: number }
    collapsed: '_wme_nepali_wms_collapsed',      // { cardStorageKey: boolean }
    subTab: '_wme_nepali_wms_subtab',            // bare tab id (string)
    layerOffsets: '_wme_nepali_wms_layer_offsets', // { layerName: { east, north } } in metres
    geoJsonOffsets: '_wme_nepali_geojson_offsets', // { layerName: { x, y } } in WGS84 degrees
    postal: '_wme_nepali_wms_postal',            // { wardCodes, autoLoad, subCity, provinceSuffix }
    closures: '_wme_nepali_wms_closures',        // { enabled: boolean }
    gallimapToken: '_wme_nepali_wms_gallimap_token',   // bare GalliMap access token (string)
    gallimapRadius: '_wme_nepali_wms_gallimap_radius', // bare search radius in metres (string)
    gallimapViewer: '_wme_nepali_wms_gallimap_viewer', // { width, height, left, top } of the 360 overlay
    gallimapEnabled: '_wme_nepali_wms_gallimap_enabled', // 'true' | 'false' - master switch for the whole feature
    gallimapPin: '_wme_nepali_wms_gallimap_pin',       // { lon, lat } of the drop-pin
    gallimapPinOn: '_wme_nepali_wms_gallimap_pin_on',  // 'true' | 'false' - drop-pin switch
    layerTogglers: 'WMSLayers',                  // { togglerKey: boolean } - pre-existing key
  };

  /* ==================================================================
     PERSISTENCE HELPERS
     Every preference the script remembers lives in localStorage as JSON,
     and every one of them has to survive a corrupt entry, a disabled
     storage (private mode) and a full quota. Those three failure modes
     are handled once, here, instead of in ~10 save/load pairs.

     The loads return the `fallback` rather than throwing, so a caller can
     read a store and use the result directly without its own try/catch.
     ================================================================== */

  /** Reads a JSON store, or `fallback` when it is missing, empty or corrupt. */
  function npwLoadJson(storageKey, fallback) {
    try {
      var raw = localStorage.getItem(storageKey);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed === null || parsed === undefined ? fallback : parsed;
    } catch (e) {
      return fallback;
    }
  }

  /** Writes a JSON store. A failed write is dropped - it must never break the script. */
  function npwSaveJson(storageKey, value) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(value));
    } catch (e) {
      // Ignore: quota exceeded, storage disabled, or a serialisation failure.
    }
  }

  // Reads one key out of a shared JSON object store - the shape `.npw-card` collapse
  // state, per-category opacity and per-layer offsets all use. `fallback` is returned
  // when the store has no entry for `name`.
  function npwLoadEntry(storageKey, name, fallback) {
    var all = npwLoadJson(storageKey, {});
    return all && typeof all === 'object' && all[name] !== undefined ? all[name] : fallback;
  }

  /** Writes one key into a shared JSON object store, leaving the others untouched. */
  function npwSaveEntry(storageKey, name, value) {
    var all = npwLoadJson(storageKey, {});
    if (!all || typeof all !== 'object') all = {};
    all[name] = value;
    npwSaveJson(storageKey, all);
  }

  // Reads a plain string preference. Storage returns strings, so this is the
  // non-JSON counterpart of npwLoadJson - used by the remembered sub-tab and the
  // master toggle, which store a bare value rather than an object.
  function npwLoadString(storageKey, fallback) {
    try {
      var raw = localStorage.getItem(storageKey);
      return raw === null ? fallback : raw;
    } catch (e) {
      return fallback;
    }
  }

  /** Writes a plain string preference. */
  function npwSaveString(storageKey, value) {
    try {
      localStorage.setItem(storageKey, value);
    } catch (e) {
      // Ignore - see npwSaveJson.
    }
  }

  /* ==================================================================
     GALLIMAP 360 STREET VIEW
     Two token-gated endpoints:
       GET /api/v1/streetmarker/getnearestimage/{lat},{lng}/{threshold}?accessToken=…
         -> JSON envelope describing the nearest captured panorama
       GET /api/v1/streetview/{yy-mm-dd}/{seq}/{seq}_…_NNNNNN.jpg?accessToken=…
         -> the equirectangular JPEG itself (delivered in the envelope as data.imgurl)
     The token is the user's own and is never shipped in the script source: it is
     pasted into the "GalliMap 360" card once and kept in localStorage.
     ================================================================== */
  var GALLIMAP_BASE = 'https://image-init.gallimap.com/api/v1';
  var GALLIMAP_TOKEN_KEY = '_wme_nepali_wms_gallimap_token';
  var GALLIMAP_RADIUS_KEY = '_wme_nepali_wms_gallimap_radius';
  var GALLIMAP_DEFAULT_RADIUS = 20;
  var GALLIMAP_ENABLED_KEY = '_wme_nepali_wms_gallimap_enabled';

  /**
   * Master switch for the whole GalliMap feature. Defaults to OFF: a user who never opens
   * the card should get no pin, no map-click handling and no requests.
   * @returns {boolean}
   */
  function galliMapEnabled() {
    return npwLoadString(GALLIMAP_ENABLED_KEY, null) === 'true';
  }

  /** The GalliMap access token, or '' when the user has not set one. */
  function galliMapToken() {
    return npwLoadString(GALLIMAP_TOKEN_KEY, '').trim();
  }

  /** The search radius in metres, falling back to the default. */
  function galliMapRadius() {
    var n = Number(npwLoadString(GALLIMAP_RADIUS_KEY, ''));
    return isFinite(n) && n > 0 ? n : GALLIMAP_DEFAULT_RADIUS;
  }

  /**
   * Turns a non-2xx GalliMap response into a message a mapper can act on.
   * Prefers the API's own `message`; falls back to a status-specific default.
   * @param {number} status the HTTP status code
   * @param {?Object} body the parsed JSON body, or null when it did not parse
   * @returns {string}
   */
  function galliMapStatusMessage(status, body) {
    var apiMessage = body && typeof body === 'object' ? String(body.message || '').trim() : '';
    if (status === 401 || status === 403) {
      return apiMessage || 'GalliMap rejected the access token (HTTP ' + status + '). Check the token in this card.';
    }
    if (status === 404) {
      // Per GalliMap's docs a genuine "nothing here" is HTTP 200 with success:false,
      // so a 404 means the REQUEST was rejected - usually the token. Do not claim
      // "no coverage": that is now known to be wrong and sends users down the
      // wrong path. Report the API's own message, or the URL we actually sent.
      return apiMessage || ('GalliMap rejected the lookup (HTTP 404). ' + (body && body.__url ? 'URL: ' + body.__url : ''));
    }
    return apiMessage || 'GalliMap HTTP ' + status;
  }

  /**
   * Raises a toast for a GalliMap event. The card has its own inline status line; a toast
   * is for things the user should notice without watching the panel - a failure, or a
   * completed action. Never throws: WazeToastr may be missing, and a lost notification
   * must not break the lookup that raised it.
   * @param {'success'|'warning'|'error'|'info'} level
   * @param {string} message
   * @param {number} [durationMs]
   */
  function galliMapToast(level, message, durationMs) {
    try {
      var alert = WazeToastr.Alerts[level] || WazeToastr.Alerts.info;
      alert(scriptName, message, false, false, durationMs || 4000);
    } catch (e) {
      console.warn(scriptName + ': WazeToastr ' + level + ' failed', e);
    }
  }

  // JSON GET through GM_xmlhttpRequest (no CORS limits), mirroring npGisFetchText.
  function galliMapFetchJson(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      GM_xmlhttpRequest({
        method: 'GET',
        url: url,
        headers: { Accept: 'application/json' },
        timeout: timeoutMs || 20000,
        onload: function (response) {
          var parsed = null;
          try {
            parsed = JSON.parse(response.responseText);
          } catch (e) {
            parsed = null; // a non-JSON body is only fatal on a 2xx (see below)
          }
          if (response.status < 200 || response.status >= 300) {
            // GalliMap's docs say a real "no image" is HTTP 200 with success:false,
            // so a non-2xx here is a REJECTED REQUEST, not an empty result. Log the
            // exact URL and body once so the cause is visible instead of guessed.
            console.warn(scriptName + ': GalliMap HTTP ' + response.status, { url: url, body: response.responseText });
            if (parsed && typeof parsed === 'object') parsed.__url = url;
            var err = new Error(galliMapStatusMessage(response.status, parsed));
            err.gallimapStatus = response.status;
            reject(err);
            return;
          }
          if (parsed === null) {
            reject(new Error('GalliMap returned a non-JSON response'));
            return;
          }
          resolve(parsed);
        },
        onerror: function () {
          reject(new Error('GalliMap network error'));
        },
        ontimeout: function () {
          reject(new Error('GalliMap request timeout'));
        },
      });
    });
  }

  // Nearest capture to a WGS84 lon/lat. GalliMap's own site requests this route with a
  // LITERAL comma between the two numbers:
  //   /streetmarker/getnearestimage/27.712649267492935,85.32865297387235/20?accessToken=…
  // The `%2C` spelling in the docs prose is NOT accepted by this route (it 404s), so the
  // pair is sent unescaped. The accessToken is sent RAW too: percent-encoding corrupts
  // any token containing + / = (base64/JWT).
  function galliMapNearestImage(lon, lat) {
    var token = galliMapToken();
    if (!token) return Promise.reject(new Error('GalliMap token not set (see the GalliMap 360 card).'));
    var url =
      GALLIMAP_BASE + '/streetmarker/getnearestimage/' +
      lat + ',' + lon + '/' + galliMapRadius() +
      '?accessToken=' + token;
    return galliMapFetchJson(url);
  }

  /**
   * Unwraps the documented getnearestimage envelope:
   *   { success, message, data: { image, folder, lat, lng, distance, imgurl } }
   * A deployment that returns the data object directly is still accepted.
   * @returns {{ok: boolean, message: string, url: string,
   *            capture: {lon: number, lat: number}|null,
   *            distance: number|null, image: string}}
   */
  function galliMapPickImage(payload) {
    var body = payload || {};
    // Documented envelope first; fall back to a flatter body if one is ever returned.
    var data = body.data && typeof body.data === 'object' ? body.data : body;
    var ok = body.success !== false; // an absent `success` is treated as OK

    var url = data.imgurl || data.url || data.imageUrl || data.image_url || data.streetImage || data.imagePath || '';
    // GalliMap returns a root-relative path in some deployments and an absolute URL in
    // others (the site's own imagery URL is absolute, e.g.
    // /api/v1/streetview/2023_02_01/…/….jpg?accessToken=…). Resolve root-relative ones
    // against the image host, and if the URL carries no accessToken of its own, append
    // the user's so the <img>/Pannellum load is not rejected with 401.
    if (url && url.charAt(0) === '/') url = 'https://image-init.gallimap.com' + url;
    if (url && url.indexOf('accessToken=') === -1) {
      var imgToken = galliMapToken();
      if (imgToken) url += (url.indexOf('?') === -1 ? '?' : '&') + 'accessToken=' + imgToken;
    }

    var lat = Number(data.lat);
    var lon = Number(data.lng);
    var capture = isFinite(lat) && isFinite(lon) ? { lon: lon, lat: lat } : null;

    var distance = Number(data.distance);

    return {
      ok: ok && !!url,
      message: body.message || (ok ? '' : 'No 360 image found'),
      url: url,
      capture: capture,
      distance: isFinite(distance) ? distance : null,
      image: String(data.image || ''),
    };
  }

  /* ==================================================================
     SDK KEYBOARD SHORTCUTS
     Replaces the legacy W.accelerators + I18n registration. Keys are
     assigned by the user in WME Settings -> Keyboard Shortcuts and are
     persisted here as { settingsKey: { raw, combo } }.
     Pattern ported from WME EZRoad Mod.
     ================================================================== */
  var sdkShortcutDefs = []; // { id, description, settingsKey, callback } - filled by addLayerToggler()
  var SHORTCUTS_STORAGE_KEY = '_wme_nepali_wms_shortcuts';
  var LEGACY_SHORTCUTS_KEY_SUFFIX = 'KBS'; // WME stored W.accelerators keys under "<scriptName>KBS"
  // settingsKeys whose saved key could not be assigned (conflict) - the sync poll
  // skips them so a preserved key is never clobbered back to null.
  var _conflictBlockedKeys = new Set();
  // settingsKey -> stale combo that getAllShortcuts() still reports after WME moved
  // that key away (SDK quirk: originalShortcut is not cleared on conflict resolution).
  var _conflictStaleKeys = new Map();
  var _shortcutsSyncTimer = null;

  // --- Key-code <-> SDK combo conversion (shared library) -------------
  // The keyCode <-> key-name <-> shortcut-string tables live in the shared "WME Key
  // Codes" library (@require above), so this script no longer carries its own copy of
  // them. A local table that misses a key converts it to "no key", which silently
  // unassigns the shortcut; the library returns null for anything it does not
  // understand and covers the raw "modifierMask,keyCode" form WME actually stores.
  var _KC = (typeof WMEKeyCodes !== 'undefined' && WMEKeyCodes)
    || (typeof unsafeWindow !== 'undefined' && unsafeWindow.WMEKeyCodes)
    || null;

  if (!_KC) {
    console.error(scriptName + ': WMEKeyCodes library NOT loaded - keyboard shortcuts are disabled. Check the @require URL or reinstall the script.');
  } else {
    // Prove the loaded copy actually converts - a stale or broken file served from the
    // @require URL would otherwise only surface later as a shortcut that appears in
    // WME's list but never fires.
    var _kcProbe = _KC.normalize('Ctrl+Up');
    if (_kcProbe.raw !== '1,38' || _kcProbe.combo !== 'C+\u2191') {
      console.warn(scriptName + ': WMEKeyCodes self-check FAILED - "Ctrl+Up" gave ' + JSON.stringify(_kcProbe) + ', expected raw "1,38" / combo "C+\u2191". The @require URL may be serving an old or broken copy of the library.');
    }
  }

  // Normalized persistence record: { raw, combo, keys }.
  // raw = machine form ("1,38"), combo = display form ("C+\u2191"), keys = the exact
  // string the SDK reported. The three spellings are not interchangeable, so
  // _shortcutKeyCandidates() below turns a record into the ordered list to try.
  function _normalizeShortcut(value) {
    return _KC ? _KC.normalize(value) : { raw: null, combo: null, keys: null };
  }

  // A genuine binding string, i.e. not one of the markers WME uses for "no key".
  function _isAssignableKeyString(value) {
    return typeof value === 'string' && value.trim() !== '' && !/^(-1|none|null|undefined)$/i.test(value.trim());
  }

  // WME's shortcut parser resolves a plain character ("G"), modifier+character
  // ("A+R") and modifier+keyCode NUMBER ("C+32") - and nothing else. A key NAME or
  // glyph ("C+\u2191", "S+PageUp") is stored verbatim, so the shortcut appears in WME
  // Settings but no key binds. Which spellings to try, and in what order, is the shared
  // library's job: it owns the tables that produced the combo, so it is the only place
  // where "the combo we saved" and "the string WME will bind" stay consistent.
  function _shortcutKeyCandidates(record) {
    if (_KC && typeof _KC.comboCandidates === 'function') return _KC.comboCandidates(record);
    if (_KC) {
      console.warn(scriptName + ': WMEKeyCodes v' + _KC.VERSION + ' has no comboCandidates() - update the library, otherwise keys whose display form carries a key name (Ctrl+Up, PageUp, ...) cannot bind. Falling back to the saved spellings.');
    }
    return [record.combo, record.keys, record.raw].filter(_isAssignableKeyString);
  }

  // --- Persistence ---------------------------------------------------
  // Unlike the other stores these two log a warning rather than staying silent: a lost
  // shortcut assignment is something the user has to know about, because it is work they
  // did in WME's settings rather than state the script can rebuild.
  function loadShortcutKeys() {
    try {
      var saved = JSON.parse(localStorage.getItem(SHORTCUTS_STORAGE_KEY) || '{}');
      return saved && typeof saved === 'object' ? saved : {};
    } catch (e) {
      console.warn(scriptName + ': could not read saved shortcut keys', e);
      return {};
    }
  }

  function saveShortcutKeys(keys) {
    try {
      localStorage.setItem(SHORTCUTS_STORAGE_KEY, JSON.stringify(keys));
    } catch (e) {
      console.warn(scriptName + ': could not save shortcut keys', e);
    }
  }

  // Migrate keys the user had assigned to the old W.accelerators shortcuts so they
  // survive the switch to the SDK. Legacy format: "<scriptName>KBS" holding
  // [{ "<shortcutString>": "<actionId>" }], where actionId was the layer key.
  function migrateLegacyShortcuts() {
    if (!_KC) return; // no converter - never write null records over saved keys
    var legacyStoreKey = scriptName + LEGACY_SHORTCUTS_KEY_SUFFIX;
    var legacyRaw;
    try {
      legacyRaw = JSON.parse(localStorage.getItem(legacyStoreKey));
      if (!Array.isArray(legacyRaw)) return;
    } catch (e) {
      return; // no legacy data
    }

    var keys = loadShortcutKeys();
    var knownSettingsKeys = new Set(sdkShortcutDefs.map(function (d) {
      return d.settingsKey;
    }));
    var migrated = 0;

    legacyRaw.forEach(function (entry) {
      if (!entry) return;
      var shortcutString = Object.keys(entry)[0];
      if (!shortcutString) return;
      var actionId = entry[shortcutString];
      if (!knownSettingsKeys.has(actionId)) return; // not one of our layers
      if (shortcutString === '-1' || shortcutString === 'None' || shortcutString === '') return;
      if (keys[actionId] && keys[actionId].combo !== null) return; // already assigned

      // Legacy values are bare key codes with no modifier prefix. Prefix "0," so a
      // single-digit code (8 = Backspace) is not read as the character '8'.
      var legacyShortcut = String(shortcutString);
      if (/^\d+$/.test(legacyShortcut)) legacyShortcut = '0,' + legacyShortcut;
      keys[actionId] = _normalizeShortcut(legacyShortcut);
      migrated++;
    });

    if (migrated > 0) {
      saveShortcutKeys(keys);
      localStorage.removeItem(legacyStoreKey);
      console.log(scriptName + ': migrated ' + migrated + ' legacy shortcut key(s) to the SDK format.');
    }
  }

  var _shortcutsSyncInFlight = false;

  /** Registers one shortcut with one candidate key string. Returns 'ok' | 'conflict' | 'error'. */
  async function registerShortcutWithKeys(def, keyString) {
    if (await wmeSDK.Shortcuts.isShortcutRegistered({ shortcutId: def.id })) {
      try { await wmeSDK.Shortcuts.deleteShortcut({ shortcutId: def.id }); } catch (e) { /* wasn't registered */ }
    }
    if (keyString && typeof wmeSDK.Shortcuts.areShortcutKeysInUse === 'function') {
      try {
        if (await wmeSDK.Shortcuts.areShortcutKeysInUse({ shortcutKeys: keyString })) return 'conflict';
      } catch (e) { /* fall through to createShortcut */ }
    }
    try {
      await wmeSDK.Shortcuts.createShortcut({
        shortcutId: def.id,
        description: def.description,
        callback: def.callback,
        shortcutKeys: keyString,
      });
      return 'ok';
    } catch (error) {
      if (String(error).indexOf('already in use') !== -1) return 'conflict';
      console.error(scriptName + ': unable to create shortcut ' + def.id, error);
      return 'error';
    }
  }

  /** The key WME currently holds for one of our shortcuts (null when keyless). */
  async function registeredKeysFor(shortcutId) {
    try {
      var all = await wmeSDK.Shortcuts.getAllShortcuts();
      for (var i = 0; i < all.length; i++) {
        if (all[i].shortcutId === shortcutId) return all[i].shortcutKeys || null;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  // True when WME really stored a key after we asked for `keyString`. The SDK reports
  // its own spelling, so compare canonically rather than by string equality. A non-null
  // value we cannot canonicalise still counts as bound - overwriting a working binding
  // would be worse than a stray log line.
  async function keyWasBound(shortcutId, keyString) {
    var held = await registeredKeysFor(shortcutId);
    if (!held) return false;
    if (!_KC) return true;
    var want = _KC.toRaw(keyString);
    var got = _KC.toRaw(held);
    if (want === null || got === null) return true;
    return got === want;
  }

  // Register every layer shortcut. Re-runs are safe: a shortcut that already holds the
  // key we want is left untouched, otherwise it is deleted and recreated with the first
  // candidate spelling that actually binds. A key already taken by WME or another script
  // is preserved in storage and the shortcut is registered keyless, with a warning.
  async function initializeSDKShortcuts() {
    if (!wmeSDK?.Shortcuts || sdkShortcutDefs.length === 0) return;
    if (!_KC) return; // nothing can be converted; never overwrite saved records with nulls

    var keys = loadShortcutKeys();
    sdkShortcutDefs.forEach(function (def) {
      keys[def.settingsKey] = _normalizeShortcut(keys[def.settingsKey]);
    });

    // Duplicate combos can survive from older data: keep the first occurrence,
    // preserve (never null) the rest and register them keyless.
    var taken = {};
    var conflicts = [];
    sdkShortcutDefs.forEach(function (def) {
      var combo = keys[def.settingsKey]?.combo || null;
      if (!combo) return;
      if (taken[combo] !== undefined) {
        _conflictBlockedKeys.add(def.settingsKey);
        conflicts.push(def.description + ' (' + combo + ')');
      } else {
        taken[combo] = def.settingsKey;
      }
    });

    var boundCount = 0;
    var keptCount = 0;
    var unassignedCount = 0;
    var blockedCount = 0;
    var failedToBind = [];

    for (var i = 0; i < sdkShortcutDefs.length; i++) {
      var def = sdkShortcutDefs[i];
      var saved = keys[def.settingsKey] || {};

      // Keys we preserved but could not assign last time stay unassigned.
      if (_conflictBlockedKeys.has(def.settingsKey)) {
        await registerShortcutWithKeys(def, null);
        blockedCount++;
        continue;
      }

      // Already registered with the key we want? Leave it untouched - rewriting a
      // working registration can only disturb WME's own shortcut bookkeeping.
      if (_isAssignableKeyString(saved.combo) && (await wmeSDK.Shortcuts.isShortcutRegistered({ shortcutId: def.id }))) {
        var held = await registeredKeysFor(def.id);
        if (held && (_KC ? _KC.equals(held, saved.combo) : held === saved.combo)) {
          keptCount++;
          continue;
        }
      }

      // WME does not document which spelling createShortcut() accepts, and they are NOT
      // interchangeable: an unresolvable string silently registers a keyless shortcut,
      // which is how a key ends up listed in WME Settings but never firing. The ordering
      // comes from the shared library (see _shortcutKeyCandidates); whichever one works
      // is confirmed by reading the key back from the SDK, not by trusting the call.
      var candidates = _shortcutKeyCandidates(saved);
      if (candidates.length === 0) {
        await registerShortcutWithKeys(def, null); // never assigned a key
        unassignedCount++;
        continue;
      }

      var boundWith = null;
      for (var c = 0; c < candidates.length && boundWith === null; c++) {
        var outcome = await registerShortcutWithKeys(def, candidates[c]);
        if (outcome === 'conflict') {
          // Key taken by WME or another script - preserve the saved value, register
          // keyless, and block so the poll doesn't clobber it back.
          _conflictBlockedKeys.add(def.settingsKey);
          conflicts.push(def.description + ' (' + saved.combo + ')');
          await registerShortcutWithKeys(def, null);
          break;
        }
        if (outcome === 'ok' && (await keyWasBound(def.id, candidates[c]))) boundWith = candidates[c];
      }

      if (boundWith !== null) {
        boundCount++;
        // WME bound something other than the saved display form, i.e. the display form
        // was not resolvable on its own (arrow keys, PageUp/PageDown, ...).
        if (boundWith !== saved.combo) {
          console.log(scriptName + ' [Shortcut] ' + def.settingsKey + ': display form ' + JSON.stringify(saved.combo) + ' did not bind, using ' + JSON.stringify(boundWith));
        }
      } else {
        // Nothing bound. Register keyless so the shortcut still appears in WME's list,
        // and leave the saved value intact so the next reload retries.
        await registerShortcutWithKeys(def, null);
        failedToBind.push(def.settingsKey + ' (tried ' + JSON.stringify(candidates) + ', SDK reports ' + JSON.stringify(await registeredKeysFor(def.id)) + ')');
      }
    }

    saveShortcutKeys(keys);

    console.log(scriptName + ': shortcut keys registered: ' + boundCount + ' bound, ' + keptCount + ' left as-is, ' + unassignedCount + ' unassigned'
      + (blockedCount > 0 ? ', ' + blockedCount + ' preserved (key in use)' : '')
      + (failedToBind.length > 0 ? ', ' + failedToBind.length + ' FAILED' : ''));
    if (failedToBind.length > 0) {
      console.warn(scriptName + ': shortcuts whose saved key could not be bound:\n  ' + failedToBind.join('\n  '));
    }

    if (conflicts.length > 0) {
      console.warn(scriptName + ': shortcut conflicts (no key assigned): ' + conflicts.join(', '));
      try {
        WazeToastr.Alerts.warning(
          scriptName,
          'Shortcut conflict: ' + conflicts.join(', ') + ' could not be assigned a key. Resolve it in WME Settings \u2192 Keyboard Shortcuts.',
          false,
          false,
          8000
        );
      } catch (e) {
        console.warn(scriptName + ': WazeToastr warning failed', e);
      }
    }
  }

  // WME moves a key away from its previous owner when the user reassigns it, so the
  // SDK state is the source of truth. This syncs SDK -> localStorage for shortcuts
  // the user changed in WME Settings -> Keyboard Shortcuts.
  async function checkSDKShortcutsChanged() {
    if (_shortcutsSyncInFlight) return;
    if (!wmeSDK?.Shortcuts || sdkShortcutDefs.length === 0 || !_KC) return;
    _shortcutsSyncInFlight = true;
    try {
      var defsById = {};
      sdkShortcutDefs.forEach(function (def) {
        defsById[def.id] = def;
      });

      var sdkState = {}; // settingsKey -> { raw, combo }
      var combos = {}; // combo -> [settingsKey]
      var allShortcuts = await wmeSDK.Shortcuts.getAllShortcuts();
      allShortcuts.forEach(function (shortcut) {
        var def = defsById[shortcut.shortcutId];
        if (!def) return;
        var normalized = _normalizeShortcut(shortcut.shortcutKeys);
        sdkState[def.settingsKey] = normalized;
        if (normalized.combo) {
          (combos[normalized.combo] = combos[normalized.combo] || []).push(def.settingsKey);
        }
      });

      var keys = loadShortcutKeys();
      var changedKeys = [];
      Object.keys(sdkState).forEach(function (settingsKey) {
        var savedCombo = keys[settingsKey]?.combo || null;
        var sdkCombo = sdkState[settingsKey].combo || null;

        // Stale value from a moved key (SDK quirk fixed in v2.377; kept as defensive guard).
        if (_conflictStaleKeys.has(settingsKey)) {
          if (sdkCombo === _conflictStaleKeys.get(settingsKey)) return;
          _conflictStaleKeys.delete(settingsKey);
        }
        // Key we could not assign this session - keep the preserved saved value.
        if (_conflictBlockedKeys.has(settingsKey)) {
          if (sdkCombo === null) return;
          _conflictBlockedKeys.delete(settingsKey);
        }
        if (savedCombo !== sdkCombo) changedKeys.push(settingsKey);
      });

      // Resolve stale duplicates: when several of our shortcuts report the same combo,
      // the one that actually changed is the real holder; the others were displaced by
      // WME and must not be written back as if they still owned the key.
      var staleCleared = false;
      Object.keys(combos).forEach(function (combo) {
        var holders = combos[combo];
        if (holders.length < 2) return;
        var changedHolders = holders.filter(function (settingsKey) {
          return changedKeys.indexOf(settingsKey) !== -1;
        });
        if (changedHolders.length !== 1) return;
        holders.forEach(function (holder) {
          if (holder === changedHolders[0]) return;
          if (_conflictBlockedKeys.has(holder) || _conflictStaleKeys.has(holder)) return;
          keys[holder] = { raw: null, combo: null, keys: null };
          _conflictStaleKeys.set(holder, combo);
          staleCleared = true;
          console.log(scriptName + ': cleared stale shortcut key for ' + holder + ' (SDK still reports "' + combo + '")');
        });
      });

      if (!staleCleared && changedKeys.length === 0) return;

      changedKeys.forEach(function (settingsKey) {
        if (_conflictStaleKeys.has(settingsKey)) return;
        keys[settingsKey] = sdkState[settingsKey];
      });

      saveShortcutKeys(keys);
      console.log(scriptName + ': SDK shortcut changes saved.');
      try {
        WazeToastr.Alerts.success(scriptName, 'Keyboard shortcut(s) saved.', false, false, 2500);
      } catch (e) {
        console.warn(scriptName + ': WazeToastr success failed', e);
      }
    } finally {
      _shortcutsSyncInFlight = false;
    }
  }

  function startShortcutKeySync() {
    if (_shortcutsSyncTimer) return;
    var handler = function () {
      checkSDKShortcutsChanged().catch(function (e) {
        console.error(scriptName + ': shortcut sync failed', e);
      });
    };
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) handler();
    });
    window.addEventListener('beforeunload', handler);
    _shortcutsSyncTimer = setInterval(function () {
      if (!document.hidden) handler();
    }, 5000);
  }

  // Cached map centre latitude populated from wmeSDK.Map.getMapCenter() on init and
  // wme-map-move-end. Falls back to Nepal's latitude (27.7) until the first read - it
  // only scales metres to degrees in shift maths, so a cached value is exact enough and
  // avoids legacy W.map.getCenter() calls.
  var _cachedMapCenterLat = 27.7;

  async function refreshMapCenterLat() {
    try {
      var center = await wmeSDK.Map.getMapCenter();
      if (center && typeof center.lat === 'number' && isFinite(center.lat)) {
        _cachedMapCenterLat = center.lat;
      }
    } catch (e) {
      // Ignore - keep last cached latitude.
    }
    return _cachedMapCenterLat;
  }

  function getMapCenterLat() {
    return _cachedMapCenterLat;
  }

  // Helper: refresh the shared shift dropdown of the "Layer tools" card.
  // That dropdown is the single place the shift pad reads its target from, and it
  // lists the loaded GeoJSON layers too, so it has to be rebuilt whenever one is
  // added or cleared (see fillWMSLayersSelectList).
  function updateGeoJsonLayerSelector() {
    fillWMSLayersSelectList();
    fillStyleScopeSelect();
    if (refreshShiftedLayersListHook) refreshShiftedLayersListHook();
  }

  // The shared shift dropdown carries the layer KIND in its value, so one pad can
  // drive both engines: "wms:<toggler key>" or "geojson:<layer name>".
  // Returns null while nothing is selectable (no layer loaded yet).
  function selectedShiftTarget() {
    var select = document.getElementById('WMSLayersSelect');
    var raw = select ? select.value : '';
    if (!raw) return null;
    var sep = raw.indexOf(':');
    if (sep === -1) return null;
    return { type: raw.slice(0, sep), name: raw.slice(sep + 1) };
  }

  // The WMS togglers that currently have one of their OL2 layers on the map, with the
  // toggler key. The dropdown is keyed by TOGGLER, never by the OL2 layer name: a
  // toggler can own several layers and addLayerToggler() gives those " 0"/" 1" name
  // suffixes, and the layer's params are not a reliable way to recognise a WMS layer.
  function wmsTogglersOnMap() {
    var attached = [];
    try {
      attached = W.map.getLayers();
    } catch (e) {
      attached = [];
    }
    var list = [];
    for (var key in WMSLayerTogglers) {
      var toggler = WMSLayerTogglers[key];
      if (!toggler || (toggler.serviceType !== 'WMS' && toggler.serviceType !== 'XYZ')) continue;
      var isOnMap = toggler.layerArray.some(function (item) {
        return !!item.layer && attached.indexOf(item.layer) !== -1;
      });
      if (isOnMap) list.push({ key: key, toggler: toggler });
    }
    return list;
  }

  // The OL2 layers of one toggler that are currently on the map - the same set its
  // checkbox controls. Resolved by object identity so no name matching is involved.
  function findWmsLayersForTarget(togglerKey) {
    var toggler = WMSLayerTogglers[togglerKey];
    if (!toggler) return [];
    var attached = [];
    try {
      attached = W.map.getLayers();
    } catch (e) {
      attached = [];
    }
    return toggler.layerArray
      .map(function (item) {
        return item.layer;
      })
      .filter(function (layer) {
        return !!layer && attached.indexOf(layer) !== -1;
      });
  }

  /* ------------------------------------------------------------------
     Feature layers (LMC ward addresses / ward boundaries today; future KML, KMZ,
     GML, GPX, WKT or ZIP(SHP) imports later) - SDK feature layers.
     Replaces OL.Format.GeoJSON + OL.Layer.Vector + OL.StyleMap: the SDK's
     FeatureStyle is the OL2 style key list, so the styles are declared as style
     rules instead. Every value is read through a styleContext getter, which is what
     lets the Style Settings card restyle an already loaded layer with redrawLayer()
     without ever removing or re-adding a feature.
     ------------------------------------------------------------------ */

  // The values a feature layer uses when neither a per-layer override nor the global
  // style says otherwise. Same shape as the stored records, so the whole object can
  // be copied in and out of IndexedDB unchanged.
  //
  // These reproduce the look the LMC ward layers had before the Style Settings card
  // existed: an orange (#FF5722) outline, 2 px wide at 80% opacity, NO polygon fill,
  // and white 13 px labels with a black outline centred on the feature (labelAlign 'cm').
  var FEATURE_STYLE_DEFAULTS = {
    strokeColor: '#FF5722',      // line + polygon outline colour
    lineOpacity: 0.8,            // stroke opacity, 0-1
    lineSize: 2,                 // stroke width in px
    lineStyle: 'solid',          // 'solid' | 'dash' | 'dot'
    fillOpacity: 0,              // polygon fill opacity, 0-1 (0 = outlines only)
    fontSize: 13,                // label size in px (also the point radius)
    labelColorSync: false,       // true = label text uses the stroke colour
    labelColor: '#ffffff',       // used when labelColorSync is false
    outlineColorSync: false,     // true = label outline uses the stroke colour
    outlineColor: '#000000',     // used when outlineColorSync is false
    outlineWidthRelative: true,  // true = outline width is fontSize / 4
    outlineWidth: 3,             // used when outlineWidthRelative is false
    labelPos: 'cm',              // horizontal (l|c|r) + vertical (t|m|b) = OL2 labelAlign
    // Which property - or ${attr} template - becomes the feature label. '' keeps the
    // layer type's built-in label (properties.custom_label), LABEL_FIELD_NONE hides it.
    labelField: '',
  };

  // Sentinels for the `labelField` style value.
  var LABEL_FIELD_BUILTIN = '';        // the layer type's own label (buildings / ward)
  var LABEL_FIELD_NONE = '__none__';   // no label at all
  var LABEL_FIELD_CUSTOM = '__custom__'; // display-only: labelField holds a template

  // Formats a label from the `labelField` value. A plain property name ("district") is
  // the common case; WME GeoFile's ${attr} template syntax works as well, so several
  // properties can be combined ("${district} - ${gapa_napa}") and a literal `\n`
  // becomes a line break.
  function npwFormatLabelTemplate(template, properties) {
    var props = properties || {};
    var raw = String(template);
    if (raw.indexOf('${') === -1) {
      var value = props[raw.trim()];
      return value === undefined || value === null ? '' : String(value).trim();
    }
    return raw
      .replace(/\$\{([^}]+)\}/g, function (match, key) {
        var found = props[key.trim()];
        return found === undefined || found === null ? '' : String(found);
      })
      .replace(/\\n/g, '\n')
      .trim();
  }

  // One feature's label text, from the layer's style state. Reached through the
  // styleContext getter, so it is re-evaluated on every render - which is what lets a
  // label-field change be applied with redrawLayer() alone.
  function npwResolveLabelText(field, properties, traits) {
    var props = properties || {};
    if (field === LABEL_FIELD_NONE) return '';
    // A user-chosen field wins over the layer type's labelled/unlabelled default, which
    // is what makes the province / district / municipality levels labelable at all.
    if (field) return npwFormatLabelTemplate(field, props);
    if (!traits || !traits.labelled) return '';
    return props.custom_label || '';
  }

  /** Short single-line preview of an attribute value, for the attribute list. */
  function npwAttrPreview(value) {
    if (value === null || value === undefined) return '(empty)';
    var text = typeof value === 'object' ? JSON.stringify(value) : String(value);
    return text.length > 64 ? text.slice(0, 61) + '\u2026' : text;
  }

  // Per-type structure - the only thing that differs between layer kinds. Every style
  // value comes from the Style Settings card, so one global style can drive them all.
  var LAYER_TYPE_TRAITS = {
    buildings: { labelled: true, boldLabel: true },  // ward addresses, labelled
    boundary: { labelled: false, boldLabel: false }, // ward outline, unlabelled
    // Nepal GIS ward polygons (KML): labelled with the ward title the KML carries.
    ward: { labelled: true, boldLabel: false },
    // KMC GIS layers (kathmandu.gov.np)
    kmc_poi: { labelled: true, boldLabel: false },
    kmc_hospital: { labelled: true, boldLabel: false },
    kmc_park: { labelled: true, boldLabel: false },
    kmc_ward_office: { labelled: true, boldLabel: false },
    kmc_hotel: { labelled: true, boldLabel: false },
    kmc_school: { labelled: true, boldLabel: false },
    kmc_parking: { labelled: true, boldLabel: false },
    kmc_building: { labelled: false, boldLabel: false },
    kmc_road: { labelled: true, boldLabel: false },
    kmc_house_numbers: { labelled: true, boldLabel: true },
  };
  var KMC_ICON_BY_TYPE = {
    kmc_hospital: 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2280%22%20height%3D%2280%22%20viewBox%3D%220%200%2040%2040%22%3E%0A%20%20%20%20%3Cdefs%3E%3Cfilter%20id%3D%22s%22%20x%3D%22-50%25%22%20y%3D%22-50%25%22%20width%3D%22200%25%22%20height%3D%22200%25%22%3E%3CfeDropShadow%20dx%3D%220%22%20dy%3D%222%22%20stdDeviation%3D%222.5%22%20flood-opacity%3D%220.35%22%2F%3E%3C%2Ffilter%3E%3C%2Fdefs%3E%0A%20%20%20%20%3Ccircle%20cx%3D%2220%22%20cy%3D%2220%22%20r%3D%2214%22%20fill%3D%22%23dc2626%22%20stroke%3D%22%23fff%22%20stroke-width%3D%222%22%20filter%3D%22url(%23s)%22%2F%3E%0A%20%20%20%20%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2218%22%20height%3D%2218%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23fff%22%20stroke-width%3D%222.5%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%20class%3D%22lucide%20lucide-cross%22%20aria-hidden%3D%22true%22%20x%3D%2211%22%20y%3D%2211%22%3E%3Cpath%20d%3D%22M4%209a2%202%200%200%200-2%202v2a2%202%200%200%200%202%202h4a1%201%200%200%201%201%201v4a2%202%200%200%200%202%202h2a2%202%200%200%200%202-2v-4a1%201%200%200%201%201-1h4a2%202%200%200%200%202-2v-2a2%202%200%200%200-2-2h-4a1%201%200%200%201-1-1V4a2%202%200%200%200-2-2h-2a2%202%200%200%200-2%202v4a1%201%200%200%201-1%201z%22%3E%3C%2Fpath%3E%3C%2Fsvg%3E%0A%20%20%3C%2Fsvg%3E',
    kmc_park: 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2280%22%20height%3D%2280%22%20viewBox%3D%220%200%2040%2040%22%3E%0A%20%20%20%20%3Cdefs%3E%3Cfilter%20id%3D%22s%22%20x%3D%22-50%25%22%20y%3D%22-50%25%22%20width%3D%22200%25%22%20height%3D%22200%25%22%3E%3CfeDropShadow%20dx%3D%220%22%20dy%3D%222%22%20stdDeviation%3D%222.5%22%20flood-opacity%3D%220.35%22%2F%3E%3C%2Ffilter%3E%3C%2Fdefs%3E%0A%20%20%20%20%3Ccircle%20cx%3D%2220%22%20cy%3D%2220%22%20r%3D%2214%22%20fill%3D%22%2315803d%22%20stroke%3D%22%23fff%22%20stroke-width%3D%222%22%20filter%3D%22url(%23s)%22%2F%3E%0A%20%20%20%20%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2218%22%20height%3D%2218%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23fff%22%20stroke-width%3D%222.5%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%20class%3D%22lucide%20lucide-trees%22%20aria-hidden%3D%22true%22%20x%3D%2211%22%20y%3D%2211%22%3E%3Cpath%20d%3D%22M10%2010v.2A3%203%200%200%201%208.9%2016H5a3%203%200%200%201-1-5.8V10a3%203%200%200%201%206%200Z%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M7%2016v6%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M13%2019v3%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M12%2019h8.3a1%201%200%200%200%20.7-1.7L18%2014h.3a1%201%200%200%200%20.7-1.7L16%209h.2a1%201%200%200%200%20.8-1.7L13%203l-1.4%201.5%22%3E%3C%2Fpath%3E%3C%2Fsvg%3E%0A%20%20%3C%2Fsvg%3E',
    kmc_ward_office: 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2280%22%20height%3D%2280%22%20viewBox%3D%220%200%2040%2040%22%3E%0A%20%20%20%20%3Cdefs%3E%3Cfilter%20id%3D%22s%22%20x%3D%22-50%25%22%20y%3D%22-50%25%22%20width%3D%22200%25%22%20height%3D%22200%25%22%3E%3CfeDropShadow%20dx%3D%220%22%20dy%3D%222%22%20stdDeviation%3D%222.5%22%20flood-opacity%3D%220.35%22%2F%3E%3C%2Ffilter%3E%3C%2Fdefs%3E%0A%20%20%20%20%3Ccircle%20cx%3D%2220%22%20cy%3D%2220%22%20r%3D%2214%22%20fill%3D%22%237c3aed%22%20stroke%3D%22%23fff%22%20stroke-width%3D%222%22%20filter%3D%22url(%23s)%22%2F%3E%0A%20%20%20%20%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2218%22%20height%3D%2218%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23fff%22%20stroke-width%3D%222.5%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%20class%3D%22lucide%20lucide-landmark%22%20aria-hidden%3D%22true%22%20x%3D%2211%22%20y%3D%2211%22%3E%3Cpath%20d%3D%22M10%2018v-7%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M11.119%202.205a2%202%200%200%201%201.762%200l7.84%203.846A.5.5%200%200%201%2020.5%207h-17a.5.5%200%200%201-.22-.949z%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M14%2018v-7%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M18%2018v-7%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M3%2022h18%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M6%2018v-7%22%3E%3C%2Fpath%3E%3C%2Fsvg%3E%0A%20%20%3C%2Fsvg%3E',
    kmc_hotel: 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2280%22%20height%3D%2280%22%20viewBox%3D%220%200%2040%2040%22%3E%0A%20%20%20%20%3Cdefs%3E%3Cfilter%20id%3D%22s%22%20x%3D%22-50%25%22%20y%3D%22-50%25%22%20width%3D%22200%25%22%20height%3D%22200%25%22%3E%3CfeDropShadow%20dx%3D%220%22%20dy%3D%222%22%20stdDeviation%3D%222.5%22%20flood-opacity%3D%220.35%22%2F%3E%3C%2Ffilter%3E%3C%2Fdefs%3E%0A%20%20%20%20%3Ccircle%20cx%3D%2220%22%20cy%3D%2220%22%20r%3D%2214%22%20fill%3D%22%230f56a8%22%20stroke%3D%22%23fff%22%20stroke-width%3D%222%22%20filter%3D%22url(%23s)%22%2F%3E%0A%20%20%20%20%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2218%22%20height%3D%2218%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23fff%22%20stroke-width%3D%222.5%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%20class%3D%22lucide%20lucide-hotel%22%20aria-hidden%3D%22true%22%20x%3D%2211%22%20y%3D%2211%22%3E%3Cpath%20d%3D%22M10%2022v-6.57%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M12%2011h.01%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M12%207h.01%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M14%2015.43V22%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M15%2016a5%205%200%200%200-6%200%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M16%2011h.01%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M16%207h.01%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M8%2011h.01%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M8%207h.01%22%3E%3C%2Fpath%3E%3Crect%20x%3D%224%22%20y%3D%222%22%20width%3D%2216%22%20height%3D%2220%22%20rx%3D%222%22%3E%3C%2Frect%3E%3C%2Fsvg%3E%0A%20%20%3C%2Fsvg%3E',
    kmc_school: 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2280%22%20height%3D%2280%22%20viewBox%3D%220%200%2040%2040%22%3E%0A%20%20%20%20%3Cdefs%3E%3Cfilter%20id%3D%22s%22%20x%3D%22-50%25%22%20y%3D%22-50%25%22%20width%3D%22200%25%22%20height%3D%22200%25%22%3E%3CfeDropShadow%20dx%3D%220%22%20dy%3D%222%22%20stdDeviation%3D%222.5%22%20flood-opacity%3D%220.35%22%2F%3E%3C%2Ffilter%3E%3C%2Fdefs%3E%0A%20%20%20%20%3Ccircle%20cx%3D%2220%22%20cy%3D%2220%22%20r%3D%2214%22%20fill%3D%22%23ca8a04%22%20stroke%3D%22%23fff%22%20stroke-width%3D%222%22%20filter%3D%22url(%23s)%22%2F%3E%0A%20%20%20%20%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2218%22%20height%3D%2218%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23fff%22%20stroke-width%3D%222.5%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%20class%3D%22lucide%20lucide-graduation-cap%22%20aria-hidden%3D%22true%22%20x%3D%2211%22%20y%3D%2211%22%3E%3Cpath%20d%3D%22M21.42%2010.922a1%201%200%200%200-.019-1.838L12.83%205.18a2%202%200%200%200-1.66%200L2.6%209.08a1%201%200%200%200%200%201.832l8.57%203.908a2%202%200%200%200%201.66%200z%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M22%2010v6%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M6%2012.5V16a6%203%200%200%200%2012%200v-3.5%22%3E%3C%2Fpath%3E%3C%2Fsvg%3E%0A%20%20%3C%2Fsvg%3E',
    kmc_parking: 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2280%22%20height%3D%2280%22%20viewBox%3D%220%200%2040%2040%22%3E%0A%20%20%20%20%3Cdefs%3E%3Cfilter%20id%3D%22s%22%20x%3D%22-50%25%22%20y%3D%22-50%25%22%20width%3D%22200%25%22%20height%3D%22200%25%22%3E%3CfeDropShadow%20dx%3D%220%22%20dy%3D%222%22%20stdDeviation%3D%222.5%22%20flood-opacity%3D%220.35%22%2F%3E%3C%2Ffilter%3E%3C%2Fdefs%3E%0A%20%20%20%20%3Ccircle%20cx%3D%2220%22%20cy%3D%2220%22%20r%3D%2214%22%20fill%3D%22%230369a1%22%20stroke%3D%22%23fff%22%20stroke-width%3D%222%22%20filter%3D%22url(%23s)%22%2F%3E%0A%20%20%20%20%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2218%22%20height%3D%2218%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23fff%22%20stroke-width%3D%222.5%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%20class%3D%22lucide%20lucide-circle-parking%20lucide-parking-circle%22%20aria-hidden%3D%22true%22%20x%3D%2211%22%20y%3D%2211%22%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%2210%22%3E%3C%2Fcircle%3E%3Cpath%20d%3D%22M9%2017V7h4a3%203%200%200%201%200%206H9%22%3E%3C%2Fpath%3E%3C%2Fsvg%3E%0A%20%20%3C%2Fsvg%3E',
  };

  var STYLE_DB_NAME = 'NepaliWMSFeatureStyles';
  var STYLE_DB_VERSION = 1;
  var STYLE_DB_STORE = 'styles';
  var STYLE_LAYER_KEY_PREFIX = 'layer:';
  var LMC_BBOX_RECORD_KEY = 'lmc-ward-bboxes';

  // Mirror of the IndexedDB records: { global: style|null, overrides: { name: style } }.
  // Loaded once during init() so no layer is ever created without its style.
  var featureStyleStore = { global: null, overrides: {} };
  // layerName -> the mutable object the styleContext getters of that layer close over.
  // Writing into it + redrawLayer() restyles the layer without touching its features.
  var layerStyleStates = {};
  // layerName -> fn(state): re-applied every time that layer's style state is resolved,
  // so a structural per-layer tweak (the Nepal GIS hierarchy's per-level stroke colour
  // and relative weight) survives a Style Settings change instead of being overwritten
  // by the base resolve. An augment MUST be idempotent - it runs after every resolve.
  var layerStyleAugments = {};
  var _styleDbPromise = null;
  var _styleApplyTimer = null;

  // Whether this browser understands the IndexedDB 3 `IDBTransactionOptions` dictionary
  // (`durability`). Checking the prototype property is synchronous, spec-accurate across
  // Chrome/Edge/Firefox/Safari, and avoids opening a throwaway probe database (note:
  // `db.transaction([], ...)` with an empty store list always throws InvalidAccessError).
  var _idbDurabilitySupported = null;
  function idbSupportsDurability() {
    if (_idbDurabilitySupported !== null) return _idbDurabilitySupported;
    try {
      _idbDurabilitySupported =
        typeof IDBTransaction !== 'undefined' &&
        !!IDBTransaction.prototype &&
        'durability' in IDBTransaction.prototype;
    } catch (e) {
      _idbDurabilitySupported = false;
    }
    return _idbDurabilitySupported;
  }

  // The third argument for `db.transaction()`, in the shape the IndexedDB 3 spec defines.
  // Everything this script stores in IndexedDB is a CACHE - the feature styles, the LMC ward
  // bounding boxes and the postal sheet are all re-derivable, and the postal entry even carries
  // its own 24-hour TTL. The spec is explicit about this case: users are "encouraged to use
  // `relaxed` for ephemeral data such as caches", because a relaxed commit returns as soon as
  // the data reaches the OS rather than waiting for a flush to disk, while `strict` trades that
  // latency for durability across a power loss.
  // Nothing here is worth that trade, so every transaction asks for relaxed and falls back to
  // the engine default (`{}`) on an engine that does not know the dictionary.
  function idbCacheTransactionOptions() {
    return idbSupportsDurability() ? { durability: 'relaxed' } : {};
  }

  // --- IndexedDB: one 'styles' store holding the global style, the per-layer
  //     overrides and the cached LMC ward bounding boxes ---
  function openStyleDb() {
    if (_styleDbPromise) return _styleDbPromise;
    _styleDbPromise = (async function () {
      // Clear a stale copy of our own database first - see idbDropStaleStores. This cannot
      // throw and cannot block: on an engine without databases() it is a no-op, and a blocked
      // delete resolves false. The open below is what actually has to succeed.
      try {
        await idbDropStaleStores();
      } catch (e) {
        // Ignore - cleanup is a convenience, never a precondition.
      }
      return new Promise(function (resolve, reject) {
        var request;
        try {
          request = indexedDB.open(STYLE_DB_NAME, STYLE_DB_VERSION);
        } catch (e) {
          reject(e);
          return;
        }
        request.onupgradeneeded = function (event) {
          var db = event.target.result;
          if (!db.objectStoreNames.contains(STYLE_DB_STORE)) {
            db.createObjectStore(STYLE_DB_STORE, { keyPath: 'key' });
          }
        };
        request.onsuccess = function (event) {
          resolve(event.target.result);
        };
        request.onerror = function () {
          reject(request.error);
        };
      });
    })()
      .catch(function (e) {
        console.warn(scriptName + ': IndexedDB is unavailable, styles and the ward index will not persist.', e);
        _styleDbPromise = null;
        return null;
      });
    return _styleDbPromise;
  }

  // Runs one transaction and resolves with whatever the request returned. Resolves
  // with null when IndexedDB is unavailable, so every caller keeps working without
  // persistence instead of breaking.
  //
  // `commitNow` closes the transaction the moment the request succeeds rather than letting
  // the engine wait to see whether more work is queued (IndexedDB 3's `IDBTransaction.commit()`).
  // It exists for the one write here that carries real volume - see postalSaveCached - and is
  // ignored on an engine without `commit()`, where the transaction closes on its own.
  function styleDbRequest(mode, run, commitNow) {
    return openStyleDb()
      .then(function (db) {
        if (!db) return null;
        return new Promise(function (resolve, reject) {
          var tx;
          try {
            tx = db.transaction([STYLE_DB_STORE], mode, idbCacheTransactionOptions());
          } catch (e) {
            reject(e);
            return;
          }
          var store = tx.objectStore(STYLE_DB_STORE);
          var result = null;
          var request = run(store);
          if (request) {
            request.onsuccess = function () {
              result = request.result;
              if (commitNow && typeof tx.commit === 'function') {
                try {
                  tx.commit();
                } catch (e) {
                  // Already closing, which is the outcome commit() was asking for anyway.
                }
              }
            };
            request.onerror = function () {
              reject(request.error);
            };
          }
          tx.oncomplete = function () {
            resolve(result);
          };
          tx.onerror = function () {
            reject(tx.error);
          };
          tx.onabort = function () {
            reject(tx.error);
          };
        });
      })
      .catch(function (e) {
        console.warn(scriptName + ': style storage request failed', e);
        return null;
      });
  }

  function styleDbGet(key) {
    return styleDbRequest('readonly', function (store) {
      return store.get(key);
    });
  }

  function styleDbPut(key, value) {
    return styleDbRequest('readwrite', function (store) {
      return store.put({ key: key, style: value });
    });
  }

  function styleDbDelete(key) {
    return styleDbRequest('readwrite', function (store) {
      return store.delete(key);
    });
  }

  // --- IndexedDB 3 cache database (separate from NepaliWMSFeatureStyles so
  //     user styles are never touched and loadFeatureStyles()'s getAll() stays fast).
  //     Uses { durability: 'relaxed' } + tx.commit() for fast OS-cache writes:
  //       'gis'       -> parsed Nepal GIS KMLs & dissolved outlines (persistent, no TTL)
  //       'lmc'       -> Lalitpur HN ward buildings & boundaries (persistent, no TTL)
  //       'kmc'       -> KMC vector layers & MVT tiles (persistent, no TTL)
  //       'panoramas' -> compressed GalliMap 360 JPEG Blobs (7-day TTL, max 20)
  var GIS_CACHE_DB_NAME = 'NepaliWMSGisCache';
  var GIS_CACHE_DB_VERSION = 2;
  var GIS_CACHE_STORE = 'gis';
  var LMC_CACHE_STORE = 'lmc';
  var KMC_CACHE_STORE = 'kmc';
  var PANO_CACHE_STORE = 'panoramas';
  var GIS_CACHE_TTL_MS = 0; // 0 = no TTL (manual safe refresh)
  var LMC_CACHE_TTL_MS = 0; // 0 = no TTL (manual safe refresh)
  var KMC_CACHE_TTL_MS = 0; // 0 = no TTL (manual safe refresh)
  var PANO_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  var GIS_CACHE_MAX_ENTRIES = 0; // 0 = uncapped
  var PANO_CACHE_MAX_ENTRIES = 20;
  var _gisCacheDbPromise = null;

  function openGisCacheDb() {
    if (_gisCacheDbPromise) return _gisCacheDbPromise;
    _gisCacheDbPromise = new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      var request;
      try {
        request = indexedDB.open(GIS_CACHE_DB_NAME, GIS_CACHE_DB_VERSION);
      } catch (e) {
        reject(e);
        return;
      }
      request.onupgradeneeded = function (event) {
        var db = event.target.result;
        [GIS_CACHE_STORE, LMC_CACHE_STORE, KMC_CACHE_STORE, PANO_CACHE_STORE].forEach(function (name) {
          if (!db.objectStoreNames.contains(name)) {
            var store = db.createObjectStore(name, { keyPath: 'key' });
            store.createIndex('ts', 'ts', { unique: false });
          }
        });
      };
      request.onsuccess = function (event) {
        resolve(event.target.result);
      };
      request.onerror = function () {
        reject(request.error);
      };
    }).catch(function (e) {
      console.warn(scriptName + ': IndexedDB cache unavailable, falling back to network.', e);
      _gisCacheDbPromise = null;
      return null;
    });
    return _gisCacheDbPromise;
  }

  /** Reads a non-expired entry from NepaliWMSGisCache (ttlMs <= 0 / falsy = never expires). */
  function idbCacheGet(storeName, key, ttlMs) {
    return openGisCacheDb()
      .then(function (db) {
        if (!db) return null;
        return new Promise(function (resolve) {
          var tx;
          try {
            tx = db.transaction([storeName], 'readonly', idbCacheTransactionOptions());
          } catch (e) {
            resolve(null);
            return;
          }
          var req = tx.objectStore(storeName).get(key);
          req.onsuccess = function () {
            var rec = req.result;
            if (!rec || !rec.ts) {
              resolve(null);
              return;
            }
            if (ttlMs && ttlMs > 0 && Date.now() - rec.ts > ttlMs) {
              resolve(null);
              return;
            }
            resolve(rec);
          };
          req.onerror = function () { resolve(null); };
          tx.onerror = function () { resolve(null); };
          tx.onabort = function () { resolve(null); };
        });
      })
      .catch(function () {
        return null;
      });
  }

  /** Returns { count, latestTs } for a store in NepaliWMSGisCache (for UI status display). */
  function idbCacheGetMeta(storeName) {
    return openGisCacheDb()
      .then(function (db) {
        if (!db) return { count: 0, latestTs: 0 };
        return new Promise(function (resolve) {
          var tx;
          try {
            tx = db.transaction([storeName], 'readonly', idbCacheTransactionOptions());
          } catch (e) {
            resolve({ count: 0, latestTs: 0 });
            return;
          }
          var store = tx.objectStore(storeName);
          var count = 0;
          var latestTs = 0;
          var countReq = store.count();
          countReq.onsuccess = function () {
            count = countReq.result || 0;
            if (count === 0 || !store.indexNames.contains('ts')) {
              resolve({ count: count, latestTs: 0 });
              return;
            }
            var curReq = store.index('ts').openKeyCursor(null, 'prev');
            curReq.onsuccess = function () {
              latestTs = curReq.result ? Number(curReq.result.key) || 0 : 0;
              resolve({ count: count, latestTs: latestTs });
            };
            curReq.onerror = function () { resolve({ count: count, latestTs: 0 }); };
          };
          countReq.onerror = function () { resolve({ count: 0, latestTs: 0 }); };
        });
      })
      .catch(function () {
        return { count: 0, latestTs: 0 };
      });
  }

  /** Returns all primary keys in a store in NepaliWMSGisCache. */
  function idbCacheGetAllKeys(storeName) {
    return openGisCacheDb()
      .then(function (db) {
        if (!db) return [];
        return new Promise(function (resolve) {
          var tx;
          try {
            tx = db.transaction([storeName], 'readonly', idbCacheTransactionOptions());
          } catch (e) {
            resolve([]);
            return;
          }
          var req = tx.objectStore(storeName).getAllKeys();
          req.onsuccess = function () { resolve(req.result || []); };
          req.onerror = function () { resolve([]); };
        });
      })
      .catch(function () {
        return [];
      });
  }

  function formatCacheDate(ts) {
    if (!ts) return '';
    try {
      return new Date(ts).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
    } catch (e) {
      return '';
    }
  }

  /** Writes an entry into NepaliWMSGisCache with relaxed durability and prunes oldest entries past maxEntries. */
  function idbCachePut(storeName, record, maxEntries) {
    return openGisCacheDb()
      .then(function (db) {
        if (!db) return;
        return new Promise(function (resolve) {
          var tx;
          try {
            tx = db.transaction([storeName], 'readwrite', idbCacheTransactionOptions());
          } catch (e) {
            resolve();
            return;
          }
          var store = tx.objectStore(storeName);
          var putReq = store.put(record);
          putReq.onsuccess = function () {
            if (!maxEntries || !store.indexNames.contains('ts')) {
              if (typeof tx.commit === 'function') {
                try { tx.commit(); } catch (e) { /* closing */ }
              }
              return;
            }
            var countReq = store.count();
            countReq.onsuccess = function () {
              var excess = (countReq.result || 0) - maxEntries;
              if (excess <= 0) {
                if (typeof tx.commit === 'function') {
                  try { tx.commit(); } catch (e) { /* closing */ }
                }
                return;
              }
              var removed = 0;
              var cursorReq = store.index('ts').openKeyCursor(null, 'next');
              cursorReq.onsuccess = function () {
                var cursor = cursorReq.result;
                if (cursor && removed < excess) {
                  store.delete(cursor.primaryKey);
                  removed++;
                  cursor.continue();
                } else if (typeof tx.commit === 'function') {
                  try { tx.commit(); } catch (e) { /* closing */ }
                }
              };
            };
          };
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { resolve(); };
          tx.onabort = function () { resolve(); };
        });
      })
      .catch(function () {
        // Cache writes are best-effort; never fail a render on quota or private mode.
      });
  }

  // Lists the IndexedDB databases this origin holds, via the IndexedDB 3 `databases()` method.
  // Not supported everywhere yet (Chrome 71+, Edge 79+, Firefox 126+, Safari 14+), so it is
  // probed before use and resolves with `null` on an engine without it - which is why every
  // caller treats the result as optional rather than assuming a list.
  // @returns {Promise<Array<{name: string, version: number}>|null>} null when unsupported.
  function idbListDatabases() {
    try {
      if (typeof indexedDB === 'undefined' || typeof indexedDB.databases !== 'function') {
        return Promise.resolve(null);
      }
      return indexedDB.databases().catch(function () {
        return null;
      });
    } catch (e) {
      return Promise.resolve(null);
    }
  }

  // Deletes our own database if it is left over from a schema this build no longer uses.
  // The styles store is shared by the feature styles, the LMC ward bounding boxes and the
  // postal sheet, so a change to its shape has to be able to start clean rather than read
  // records it can no longer interpret. `databases()` is what makes that check cheap: without
  // it, the only way to spot a stale copy is to open the database and inspect its stores.
  // Nothing is deleted on a guess. The name must match ours exactly, the version must be one
  // this build does not expect, AND the store must be missing or unrecognised - so a database
  // this build can still read is never touched, however old it is.
  // @returns {Promise<boolean>} true when a stale copy was deleted.
  async function idbDropStaleStores() {
    var list = await idbListDatabases();
    if (!Array.isArray(list)) return false;

    var mine = list.filter(function (entry) {
      return entry && entry.name === STYLE_DB_NAME;
    });
    if (mine.length === 0) return false;

    var stale = mine.some(function (entry) {
      // A FUTURE version of our own database is not ours to delete - a newer build owns it.
      return typeof entry.version === 'number' && entry.version < STYLE_DB_VERSION;
    });
    if (!stale) return false;

    return new Promise(function (resolve) {
      var request;
      try {
        request = indexedDB.deleteDatabase(STYLE_DB_NAME);
      } catch (e) {
        resolve(false);
        return;
      }
      request.onsuccess = function () {
        console.log(scriptName + ': removed a stale "' + STYLE_DB_NAME + '" database.');
        resolve(true);
      };
      request.onerror = function () {
        resolve(false);
      };
      // Another tab holding the old database open blocks the delete; the cached data is
      // rebuilt on the next fetch either way, so this is not worth surfacing.
      request.onblocked = function () {
        resolve(false);
      };
    });
  }

  // Reads the global style and every per-layer override into the in-memory mirror.
  // Called from init() before the panel - and therefore before any layer - is built.
  async function loadFeatureStyles() {
    var records = await styleDbRequest('readonly', function (store) {
      return store.getAll();
    });
    if (!Array.isArray(records)) return;
    records.forEach(function (record) {
      if (!record || !record.key) return;
      if (record.key === 'global') {
        featureStyleStore.global = record.style || null;
      } else if (record.key.indexOf(STYLE_LAYER_KEY_PREFIX) === 0) {
        featureStyleStore.overrides[record.key.slice(STYLE_LAYER_KEY_PREFIX.length)] = record.style || {};
      }
    });
    var overrideCount = Object.keys(featureStyleStore.overrides).length;
    console.log(scriptName + ': style settings loaded (' + overrideCount + ' layer override(s)).');
  }

  // --- Style resolution ---------------------------------------------------
  // The raw values of a layer: its override when it has one, otherwise the global
  // style, with the defaults filling any gap. The card uses these so the stored
  // sentinels ("match stroke") stay visible as switches.
  function rawStyleValues(layerName) {
    var source = (layerName && featureStyleStore.overrides[layerName]) || featureStyleStore.global || {};
    var values = {};
    Object.keys(FEATURE_STYLE_DEFAULTS).forEach(function (key) {
      var value = source[key];
      values[key] = value === undefined || value === null ? FEATURE_STYLE_DEFAULTS[key] : value;
    });
    if (layerName === KMC_HN_LAYER_NAME && !values.labelField) {
      values.labelField = KMC_HN_DEFAULT_LABEL;
    }
    return values;
  }

  // The values the styleContext getters report: the sentinels are resolved here, so
  // "match stroke" and "relative to font size" need no branching at render time.
  function resolveStyleValues(raw) {
    var values = {};
    Object.keys(FEATURE_STYLE_DEFAULTS).forEach(function (key) {
      values[key] = raw[key] === undefined || raw[key] === null ? FEATURE_STYLE_DEFAULTS[key] : raw[key];
    });
    values.fontSize = Number(values.fontSize) || FEATURE_STYLE_DEFAULTS.fontSize;
    values.lineSize = Number(values.lineSize) || 0;
    values.lineOpacity = Math.max(0, Math.min(1, Number(values.lineOpacity)));
    values.fillOpacity = Math.max(0, Math.min(1, Number(values.fillOpacity)));
    values.labelColor = values.labelColorSync ? values.strokeColor : values.labelColor;
    values.outlineColor = values.outlineColorSync ? values.strokeColor : values.outlineColor;
    values.outlineWidthValue = values.outlineWidthRelative
      ? values.fontSize / 4
      : Number(values.outlineWidth) || 0;
    return values;
  }

  // Pushes resolved values into the mutable state object of a layer, keeping the
  // object identity its getters closed over.
  function writeLayerStyleState(layerName, values) {
    if (!layerStyleStates[layerName]) layerStyleStates[layerName] = {};
    var state = layerStyleStates[layerName];
    Object.keys(values).forEach(function (key) {
      state[key] = values[key];
    });
    return state;
  }

  /** Re-runs a layer's structural style tweak, if it registered one. */
  function applyLayerStyleAugment(layerName) {
    var augment = layerStyleAugments[layerName];
    if (!augment) return;
    var state = layerStyleStates[layerName];
    if (!state) return;
    augment(state);
  }

  // styleContext for one layer. The SDK re-calls these getters on every render pass,
  // which is what makes redrawLayer() enough to restyle a loaded layer.
  function buildLayerStyleContext(layerName, layerType) {
    var state = layerStyleStates[layerName];
    var traits = LAYER_TYPE_TRAITS[layerType] || LAYER_TYPE_TRAITS.buildings;
    return {
      // The label source is the layer's `labelField`, read live so redrawLayer() is
      // enough to change it: '' = the type's built-in label, a sentinel = no label,
      // anything else is a property name or a ${attr} template.
      getLabel: function (context) {
        var properties = (context && context.feature && context.feature.properties) || {};
        return npwResolveLabelText(state.labelField, properties, traits);
      },
      getStroke: function () { return state.strokeColor; },
      getLineOpacity: function () { return state.lineOpacity; },
      getLineSize: function () { return state.lineSize; },
      getLineStyle: function () { return state.lineStyle; },
      getFillOpacity: function () { return state.fillOpacity; },
      getFontSize: function () { return state.fontSize + 'px'; },
      getFontColor: function () { return state.labelColor; },
      getLabelOutlineColor: function () { return state.outlineColor; },
      getLabelOutlineWidth: function () { return state.outlineWidthValue; },
      getLabelAlign: function () { return state.labelPos; },
    };
  }

  // The style rules themselves: structure lives here, every value comes from the
  // getters above. pointRadius follows the label size, the way WME GeoFile does it.
  function buildLayerStyleRules(layerType) {
    var traits = LAYER_TYPE_TRAITS[layerType] || LAYER_TYPE_TRAITS.buildings;
    var kmcIcon = KMC_ICON_BY_TYPE[layerType];
    var defaultRule = {
      style: {
        stroke: true,
        strokeColor: '${getStroke}',
        strokeOpacity: '${getLineOpacity}',
        strokeWidth: '${getLineSize}',
        strokeDashstyle: '${getLineStyle}',
        fill: true,
        fillColor: '${getStroke}',
        fillOpacity: '${getFillOpacity}',
        pointRadius: '${getFontSize}',
        fontSize: '${getFontSize}',
        fontColor: '${getFontColor}',
        fontWeight: traits.boldLabel ? 'bold' : 'normal',
        fontFamily: 'inherit',
        // Always routed through the getter, never '' for an unlabelled type: both the
        // labelled/unlabelled trait and the user's labelField resolve inside getLabel,
        // so a field can be set on a layer type that is unlabelled by default.
        label: '${getLabel}',
        labelAlign: '${getLabelAlign}',
        labelOutlineColor: '${getLabelOutlineColor}',
        labelOutlineWidth: '${getLabelOutlineWidth}',
      },
    };
    if (kmcIcon) {
      return [
        {
          predicate: function (props) {
            return !!props && props.__isPoint === true;
          },
          style: {
            externalGraphic: kmcIcon,
            graphicWidth: 26,
            graphicHeight: 26,
            graphicOpacity: '${getLineOpacity}',
            fontSize: '${getFontSize}',
            fontColor: '${getFontColor}',
            fontWeight: traits.boldLabel ? 'bold' : 'normal',
            fontFamily: 'inherit',
            label: '${getLabel}',
            labelAlign: 'ct',
            labelYOffset: -16,
            labelOutlineColor: '${getLabelOutlineColor}',
            labelOutlineWidth: '${getLabelOutlineWidth}',
          },
        },
        defaultRule,
      ];
    }
    return [defaultRule];
  }

  // Restyles the loaded layers from their (possibly just changed) style. Debounced, so
  // dragging a slider through 50 values still redraws once.
  function scheduleStyleApply(onlyLayerName) {
    clearTimeout(_styleApplyTimer);
    _styleApplyTimer = setTimeout(function () {
      applyStyleToLoadedLayers(onlyLayerName);
    }, 200);
  }

  async function applyStyleToLoadedLayers(onlyLayerName) {
    var targets = [];
    loadedGeoJSONLayers.forEach(function (info) {
      if (onlyLayerName && info.name !== onlyLayerName) return;
      if (!layerStyleStates[info.name]) return;
      writeLayerStyleState(info.name, resolveStyleValues(rawStyleValues(info.name)));
      applyLayerStyleAugment(info.name);
      targets.push(info);
    });
    var refreshed = 0;
    await Promise.all(
      targets.map(async function (info) {
        try {
          await wmeSDK.Map.redrawLayer({ layerName: info.name });
          refreshed++;
        } catch (e) {
          console.warn(scriptName + ': could not restyle layer ' + info.name, e);
        }
      })
    );
    return refreshed;
  }

  // Persists the global style / a layer override and restyles what is on the map.
  function saveGlobalFeatureStyle(style) {
    featureStyleStore.global = style;
    styleDbPut('global', style);
    scheduleStyleApply();
  }

  function saveLayerFeatureStyle(layerName, style) {
    if (!layerName) return;
    featureStyleStore.overrides[layerName] = style;
    styleDbPut(STYLE_LAYER_KEY_PREFIX + layerName, style);
    scheduleStyleApply(layerName);
  }

  function clearLayerFeatureStyle(layerName) {
    if (!layerName) return;
    delete featureStyleStore.overrides[layerName];
    styleDbDelete(STYLE_LAYER_KEY_PREFIX + layerName);
    scheduleStyleApply(layerName);
  }

  function clearGlobalFeatureStyle() {
    featureStyleStore.global = null;
    styleDbDelete('global');
    scheduleStyleApply();
  }

  // Fills the Style Settings scope dropdown ("All layers (global)" + one entry per
  // loaded feature layer). Safe to call while the panel does not exist yet.
  function fillStyleScopeSelect() {
    var select = document.getElementById('npwStyleScope');
    if (!select) return;
    var previous = select.value || 'global';
    select.innerHTML = '';
    var globalOption = document.createElement('option');
    globalOption.value = 'global';
    globalOption.textContent = 'All layers (global)';
    select.appendChild(globalOption);
    var matched = false;
    loadedGeoJSONLayers.forEach(function (info) {
      var option = document.createElement('option');
      option.value = STYLE_LAYER_KEY_PREFIX + info.name;
      option.textContent = info.name;
      if (option.value === previous) matched = true;
      select.appendChild(option);
    });
    if (matched) {
      select.value = previous;
    }
    // Let the panel repopulate the controls for the scope that is now selected.
    select.dispatchEvent(new Event('change'));
  }

  /* ------------------------------------------------------------------
     "Lalitpur HN Address Wards" - viewport auto-loader
     Ported from the WME GeoFile KML loader: only the wards whose bounding box
     intersects the current viewport are fetched, off-screen layers are dropped again
     (padded viewport + grace period) and every pass is debounced, so panning does not
     hammer geonep.com.np.

     The LMC endpoints are per-ward and carry no bbox, so each ward's bbox is derived
     once from its boundary file and cached in IndexedDB - after that, a reload needs
     no boundary request at all.
     ------------------------------------------------------------------ */
  var LMC_WARD_COUNT = 29;
  var LMC_MIN_ZOOM = 11;          // auto-load is skipped below this zoom level
  var LMC_DEBOUNCE_MS = 400;      // debounce applied to wme-map-move-end
  var LMC_FETCH_CONCURRENCY = 4;  // parallel ward downloads per batch
  var LMC_MAX_LAYERS = 60;        // hard cap on the number of viewport layers
  var LMC_EVICT_PADDING = 0.5;    // keep a layer until it is 50% of a viewport clear
  var LMC_WINDOW_PADDING = 0.5;   // ...and keep the features this far outside the view
  var LMC_EVICT_GRACE_MS = 8000;  // ...and only once it has been out of range this long
  var LMC_BUILDING_URL = 'https://geonep.com.np/LMC/ajax/x_building.php?ward_no=';
  var LMC_BOUNDARY_URL = 'https://geonep.com.np/LMC/ajax/x_ward_bnd.php?ward_no=';
  var LMC_AUTO_STORAGE_KEY = '_wme_nepali_wms_lmc_auto';

  var lmcAutoEnabled = false;      // master switch of the ward group
  var lmcAutoRemoveEnabled = true; // drop layers that leave the padded viewport
  var lmcEnabledWards = {};        // ward number -> true (ticked in the group card)
  var lmcWardBboxes = null;        // ward number -> [minLon, minLat, maxLon, maxLat]
  var lmcActiveLayers = new Map(); // layer name -> { ward, kind, bbox, lastSeen }
  var lmcDebounceTimer = null;
  var lmcEvictTimer = null;        // follow-up pass once a pending eviction's grace ends
  var lmcUpdateInFlight = false;
  var lmcUpdatePending = false;
  var lmcBboxBuildPromise = null;
  var lmcViewFilterEnabled = true; // put only the features inside the padded view on a layer
  var lmcLayerWindows = {};        // layerName -> { box, ids } = what is currently on the layer
  var _featureWindowTimer = null;  // debounce for the post-pan re-window

  /** Standard bbox overlap test in [minLon, minLat, maxLon, maxLat] order. */
  function lmcBboxesIntersect(a, b) {
    return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
  }

  function lmcUnionBbox(a, b) {
    return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
  }

  /** Grows a bbox by a fraction of its own width/height on every side. */
  function lmcPadBbox(box, fraction) {
    var dx = (box[2] - box[0]) * fraction;
    var dy = (box[3] - box[1]) * fraction;
    return [box[0] - dx, box[1] - dy, box[2] + dx, box[3] + dy];
  }

  /** Current viewport as a bbox array (null while the map has no extent yet). */
  async function lmcViewportBbox() {
    try {
      var extent = await wmeSDK.Map.getMapExtent();
      if (!extent || extent.length !== 4) return null;
      return [extent[0], extent[1], extent[2], extent[3]];
    } catch (e) {
      return null;
    }
  }

  /** Bounding box of any GeoJSON coordinate nesting (Point/Line/Polygon/Multi*). */
  function lmcBboxOfCoordinates(coordinates) {
    var box = null;
    (function walk(node) {
      if (!node || node.length === 0) return;
      if (typeof node[0] === 'number') {
        var lon = Number(node[0]);
        var lat = Number(node[1]);
        if (!isFinite(lon) || !isFinite(lat)) return;
        box = box
          ? [Math.min(box[0], lon), Math.min(box[1], lat), Math.max(box[2], lon), Math.max(box[3], lat)]
          : [lon, lat, lon, lat];
        return;
      }
      for (var i = 0; i < node.length; i++) walk(node[i]);
    })(coordinates);
    return box;
  }

  function lmcBboxOfFeatures(features) {
    var box = null;
    (features || []).forEach(function (feature) {
      var featureBox = feature && feature.geometry ? lmcBboxOfCoordinates(feature.geometry.coordinates) : null;
      if (featureBox) box = box ? lmcUnionBbox(box, featureBox) : featureBox;
    });
    return box;
  }

  /** GET + parse a GeoJSON endpoint through GM_xmlhttpRequest (no CORS limits). */
  function fetchGeoJson(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      GM_xmlhttpRequest({
        method: 'GET',
        url: url,
        headers: { Accept: 'application/json' },
        timeout: timeoutMs || 30000,
        onload: function (response) {
          if (response.status < 200 || response.status >= 300) {
            reject(new Error('HTTP ' + response.status));
            return;
          }
          try {
            resolve(JSON.parse(response.responseText));
          } catch (e) {
            reject(e);
          }
        },
        onerror: function () {
          reject(new Error('network error'));
        },
        ontimeout: function () {
          reject(new Error('request timeout'));
        },
      });
    });
  }

  function lmcLayerName(ward, kind) {
    return kind === 'boundary' ? 'LMC_Ward_' + ward + '_Boundary' : 'LMC_Ward_' + ward + '_Buildings';
  }

  function setLmcStatus(text) {
    var element = document.getElementById('lmcAutoStatus');
    if (element) element.textContent = text;
  }

  /* ------------------------------------------------------------------
     "Only put the current view on the map" - feature windowing.

     A ward is fetched whole (the service takes no bbox), but only the features inside
     the (padded) view are actually put on its layer. Panning somewhere new tops the
     layer up with the features that entered the window and takes out the ones that
     left - the same padded-window + retain model WME uses for its own map objects, so
     nothing is churned while the view stays inside the already loaded window.

     The bbox of every feature is precomputed once at load time (properties.__bbox), so
     re-windowing is a four-number compare per feature plus one batched add/remove call.
     ------------------------------------------------------------------ */

  /** The bbox of a feature, as precomputed at load time (null when unknown). */
  function featureBbox(feature) {
    var box = feature && feature.properties && feature.properties.__bbox;
    return Array.isArray(box) && box.length === 4 ? box : null;
  }

  /** The current view grown by LMC_WINDOW_PADDING, i.e. what a layer should carry. */
  async function paddedViewBox() {
    var viewport = await lmcViewportBbox();
    return viewport ? lmcPadBbox(viewport, LMC_WINDOW_PADDING) : null;
  }

  /** True when `outer` fully covers `inner` - then the layer needs no new features. */
  function boxContains(outer, inner) {
    if (!Array.isArray(outer) || !Array.isArray(inner)) return false;
    return outer[0] <= inner[0] && outer[1] <= inner[1] && outer[2] >= inner[2] && outer[3] >= inner[3];
  }

  async function addFeaturesToLmcLayer(layerName, features) {
    if (!features.length) return;
    await wmeSDK.Map.dangerouslyAddFeaturesToLayerWithoutValidation({ features: features, layerName: layerName });
  }

  // Makes a layer carry exactly the features inside the padded view.
  // `force` re-windows even when the current window already covers the view - used after
  // a load, a shift or a switch flip, when the coordinates or the mode changed.
  async function windowLayerFeatures(info, force) {
    if (!info) return;

    var record = lmcLayerWindows[info.name];

    if (!lmcViewFilterEnabled) {
      // Filter off: put the whole layer back and stop tracking a window.
      if (!record) return;
      delete lmcLayerWindows[info.name];
      try {
        await addFeaturesToLmcLayer(
          info.name,
          info.sdkFeatures.filter(function (feature) {
            return !record.ids[feature.id];
          })
        );
      } catch (e) {
        console.warn(scriptName + ': could not restore all features of ' + info.name, e);
      }
      return;
    }

    var view = await paddedViewBox();
    if (!view) return; // no map extent yet - leave the layer as it is
    if (!force && record && boxContains(record.box, view)) return; // nothing new is needed

    if (!record) {
      // The layer is carrying everything right now (it was loaded before this switch was
      // turned on, or the map had no extent yet). Start from "every feature is on the
      // layer" so the diff below trims it down instead of adding duplicates.
      record = { box: null, ids: {} };
      info.sdkFeatures.forEach(function (feature) {
        record.ids[feature.id] = true;
      });
    }

    var wantedIds = {};
    var wantedFeatures = [];
    info.sdkFeatures.forEach(function (feature) {
      var box = featureBbox(feature);
      // Unknown geometry is kept, so a missing bbox can never hide data.
      if (box && !lmcBboxesIntersect(view, box)) return;
      wantedIds[feature.id] = true;
      if (!record.ids[feature.id]) wantedFeatures.push(feature);
    });

    var staleIds = [];
    Object.keys(record.ids).forEach(function (id) {
      if (!wantedIds[id]) staleIds.push(id);
    });

    try {
      if (staleIds.length) await wmeSDK.Map.removeFeaturesFromLayer({ layerName: info.name, featureIds: staleIds });
      await addFeaturesToLmcLayer(info.name, wantedFeatures);
    } catch (e) {
      console.warn(scriptName + ': could not re-window ' + info.name, e);
      return;
    }

    lmcLayerWindows[info.name] = { box: view.slice(), ids: wantedIds };
  }

  /** Re-windows every loaded feature layer (post-pan, after a switch flip, ...). */
  async function rewindowLoadedFeatureLayers(force) {
    await Promise.all(
      loadedGeoJSONLayers.map(function (info) {
        return windowLayerFeatures(info, force);
      })
    );
  }

  /** Debounced re-window after a pan/zoom, so dragging the map does not churn per frame. */
  function scheduleFeatureWindowUpdate() {
    if (!lmcViewFilterEnabled) return;
    clearTimeout(_featureWindowTimer);
    _featureWindowTimer = setTimeout(function () {
      rewindowLoadedFeatureLayers(false);
    }, 250);
  }

  /** Put only the features inside the padded view on the layers, or the whole ward. */
  function setLmcViewFilterEnabled(enabled) {
    lmcViewFilterEnabled = !!enabled;
    saveLmcAutoState();
    rewindowLoadedFeatureLayers(true);
  }

  // Ensures a bbox is known for every ward, reading the IndexedDB cache first and
  // deriving the missing ones from the ward boundary files (batched, one time only).
  async function ensureLmcWardBboxes() {
    if (lmcWardBboxes && Object.keys(lmcWardBboxes).length >= LMC_WARD_COUNT) return lmcWardBboxes;
    if (lmcBboxBuildPromise) return lmcBboxBuildPromise;

    lmcBboxBuildPromise = (async function build() {
      if (!lmcWardBboxes) {
        var cached = await styleDbGet(LMC_BBOX_RECORD_KEY);
        lmcWardBboxes = (cached && cached.style) || {};
      }

      var missing = [];
      for (var ward = 1; ward <= LMC_WARD_COUNT; ward++) {
        if (!lmcWardBboxes[ward]) missing.push(ward);
      }

      if (missing.length > 0) {
        console.log(scriptName + ': indexing ' + missing.length + ' LMC ward bbox(es) from the boundary service.');
        for (var offset = 0; offset < missing.length; offset += LMC_FETCH_CONCURRENCY) {
          var batch = missing.slice(offset, offset + LMC_FETCH_CONCURRENCY);
          setLmcStatus('Building ward index (' + Math.min(offset + LMC_FETCH_CONCURRENCY, missing.length) + '/' + missing.length + ')…');
          await Promise.all(batch.map(async function (ward) {
            try {
              var data = await fetchGeoJson(LMC_BOUNDARY_URL + ward);
              var box = lmcBboxOfFeatures(data && data.features);
              if (box) lmcWardBboxes[ward] = box;
            } catch (e) {
              console.warn(scriptName + ': could not index ward ' + ward, e);
            }
          }));
        }
        await styleDbPut(LMC_BBOX_RECORD_KEY, lmcWardBboxes);
      }

      lmcBboxBuildPromise = null;
      return lmcWardBboxes;
    })();

    return lmcBboxBuildPromise;
  }

  /** Loads one ward's address points and boundary (skipping anything already loaded). */
  async function addLmcWardLayers(ward) {
    var box = (lmcWardBboxes && lmcWardBboxes[ward]) || null;
    var added = 0;

    for (var i = 0; i < 2; i++) {
      var kind = i === 0 ? 'buildings' : 'boundary';
      var layerName = lmcLayerName(ward, kind);

      if (findGeoJsonLayer(layerName)) {
        // Already on the map (loaded earlier, or by hand) - just track it.
        if (!lmcActiveLayers.has(layerName)) {
          lmcActiveLayers.set(layerName, { ward: ward, kind: kind, bbox: box, lastSeen: Date.now() });
        }
        continue;
      }

      try {
        var url = (kind === 'buildings' ? LMC_BUILDING_URL : LMC_BOUNDARY_URL) + ward;
        var cacheKey = 'lmc:' + ward + ':' + kind;
        var cached = await idbCacheGet(LMC_CACHE_STORE, cacheKey, LMC_CACHE_TTL_MS);
        var data = cached && cached.data ? cached.data : null;
        if (!data) {
          data = await fetchGeoJson(url);
          if (data && data.features && data.features.length > 0) {
            await idbCachePut(LMC_CACHE_STORE, { key: cacheKey, ts: Date.now(), data: data }, 0);
          }
        }
        if (!data || !data.features || data.features.length === 0) {
          console.warn(scriptName + ': ward ' + ward + ' ' + kind + ' returned no features.');
          continue;
        }
        await createGeoJSONLayer(data, layerName, ward, kind);
        lmcActiveLayers.set(layerName, { ward: ward, kind: kind, bbox: box, lastSeen: Date.now() });
        added++;
      } catch (e) {
        console.warn(scriptName + ': could not load ward ' + ward + ' ' + kind, e);
      }
    }

    return added;
  }

  /** Removes one feature layer from the map and from every piece of bookkeeping. */
  async function removeLmcLayer(layerName) {
    if (findGeoJsonLayer(layerName)) {
      try {
        await wmeSDK.Map.removeAllFeaturesFromLayer({ layerName: layerName });
      } catch (e) {
        // Already gone - the removeLayer below is enough.
      }
      try {
        await wmeSDK.Map.removeLayer({ layerName: layerName });
      } catch (e) {
        if (!(wmeSDK.Errors && e instanceof wmeSDK.Errors.InvalidStateError)) {
          console.warn(scriptName + ': could not remove layer ' + layerName, e);
        }
      }
      loadedGeoJSONLayers = loadedGeoJSONLayers.filter(function (item) {
        return item.name !== layerName;
      });
    }
    lmcActiveLayers.delete(layerName);
    delete layerStyleStates[layerName];
    delete layerStyleAugments[layerName];
    delete lmcLayerWindows[layerName];
    updateGeoJsonLayerSelector();
    // Shared teardown for both loaders, so it is also the one place a Nepal GIS ward layer
    // can leave the map. If that was the last one, the address card has no ward polygon to
    // resolve a code from any more and comes down (see postalUpdateAddressCard).
    postalNotifyWardLayersChanged();
  }

  // Drops auto-loaded layers that have left the viewport. Two guards stop this from
  // thrashing while panning: a padded viewport (hysteresis) and a grace period, which
  // also keeps a pan back instant. LMC_MAX_LAYERS stays as a hard cap.
  async function pruneLmcLayers(viewport) {
    if (!Array.isArray(viewport)) return 0;
    var keep = lmcPadBbox(viewport, LMC_EVICT_PADDING);
    var now = Date.now();
    var removed = 0;

    if (lmcAutoRemoveEnabled) {
      var waiting = [];
      var entries = Array.from(lmcActiveLayers.entries());
      for (var i = 0; i < entries.length; i++) {
        var layerName = entries[i][0];
        var record = entries[i][1];
        if (!Array.isArray(record.bbox)) continue; // no bbox to test - never evicted by position
        if (lmcBboxesIntersect(keep, record.bbox)) {
          record.lastSeen = now;
          continue;
        }
        var idle = now - record.lastSeen;
        if (idle >= LMC_EVICT_GRACE_MS) {
          await removeLmcLayer(layerName);
          removed++;
        } else {
          waiting.push(LMC_EVICT_GRACE_MS - idle);
        }
      }
      // Nothing else would trigger another pass if the user stops panning now.
      if (waiting.length > 0) scheduleLmcEvictionCheck(Math.min.apply(null, waiting) + 250);
    }

    // Hard cap safety net, always active.
    var excess = lmcActiveLayers.size - LMC_MAX_LAYERS;
    if (excess > 0) {
      var oldestFirst = Array.from(lmcActiveLayers.entries()).sort(function (a, b) {
        return a[1].lastSeen - b[1].lastSeen;
      });
      for (var j = 0; j < oldestFirst.length && excess > 0; j++) {
        await removeLmcLayer(oldestFirst[j][0]);
        removed++;
        excess--;
      }
    }

    return removed;
  }

  /** Master routine: fetch the ticked wards in view, then prune what has left it. */
  async function updateLmcViewportLayers() {
    if (!lmcAutoEnabled) return;
    if (lmcUpdateInFlight) {
      lmcUpdatePending = true;
      return;
    }
    lmcUpdateInFlight = true;
    lmcUpdatePending = false;

    var viewport = await lmcViewportBbox();
    try {
      if (!viewport) {
        setLmcStatus('Waiting for the map…');
        return;
      }

      var zoom = 0;
      try {
        zoom = await wmeSDK.Map.getZoomLevel();
      } catch (e) {
        zoom = LMC_MIN_ZOOM;
      }
      if (zoom < LMC_MIN_ZOOM) {
        // Zoomed out: what is loaded is still in view, so leave it alone instead of
        // churning it away and re-fetching on the way back in.
        setLmcStatus('Zoom ' + zoom + ' — zoom in to ' + LMC_MIN_ZOOM + '+ to load wards');
        return;
      }

      var ticked = Object.keys(lmcEnabledWards)
        .map(Number)
        .sort(function (a, b) {
          return a - b;
        });
      if (ticked.length === 0) {
        await pruneLmcLayers(viewport);
        setLmcStatus('No ward ticked');
        return;
      }

      var bboxes = await ensureLmcWardBboxes();
      var wanted = ticked.filter(function (ward) {
        var box = bboxes[ward];
        return !box || lmcBboxesIntersect(viewport, box);
      });

      if (wanted.length === 0) {
        var removed = await pruneLmcLayers(viewport);
        setLmcStatus('No ticked ward in view' + (removed > 0 ? ' — removed ' + removed + ' layer(s)' : ''));
        return;
      }

      setLmcStatus('Loading ward ' + wanted.join(', ') + '…');
      var added = 0;
      for (var offset = 0; offset < wanted.length; offset += LMC_FETCH_CONCURRENCY) {
        var batch = wanted.slice(offset, offset + LMC_FETCH_CONCURRENCY);
        var results = await Promise.all(batch.map(function (ward) {
          return addLmcWardLayers(ward);
        }));
        added += results.reduce(function (total, value) {
          return total + value;
        }, 0);
      }

      var pruned = await pruneLmcLayers(viewport);
      var summary = (added > 0 ? 'Added ' + added + ' layer(s)' : 'Up to date') + ' — ' + lmcActiveLayers.size + ' loaded';
      if (pruned > 0) summary += ', removed ' + pruned;
      setLmcStatus(summary);
    } catch (e) {
      console.error(scriptName + ': ward viewport update failed', e);
      setLmcStatus('Error: ' + e.message);
    } finally {
      lmcUpdateInFlight = false;
      if (lmcUpdatePending && lmcAutoEnabled) {
        lmcUpdatePending = false;
        scheduleLmcViewportUpdate();
      }
    }
  }

  /** Debounces viewport updates so rapid panning does not trigger repeated fetches. */
  function scheduleLmcViewportUpdate() {
    if (!lmcAutoEnabled) return;
    clearTimeout(lmcDebounceTimer);
    lmcDebounceTimer = setTimeout(function () {
      updateLmcViewportLayers();
    }, LMC_DEBOUNCE_MS);
  }

  /** Queues one follow-up pass so a layer inside its grace period still gets removed. */
  function scheduleLmcEvictionCheck(delayMs) {
    if (lmcEvictTimer) return; // a pass is already queued
    lmcEvictTimer = setTimeout(function () {
      lmcEvictTimer = null;
      if (lmcAutoEnabled) updateLmcViewportLayers();
    }, Math.max(delayMs, 250));
  }

  // --- Ward group state (localStorage: prefs, IndexedDB: data) ---
  function loadLmcAutoState() {
    var saved = npwLoadJson(LMC_AUTO_STORAGE_KEY, {});
    lmcAutoEnabled = !!saved.enabled;
    lmcAutoRemoveEnabled = saved.autoRemove !== false;
    lmcViewFilterEnabled = saved.viewFilter !== false;
    lmcEnabledWards = {};
    (saved.wards || []).forEach(function (ward) {
      lmcEnabledWards[Number(ward)] = true;
    });
  }

  function saveLmcAutoState() {
    npwSaveJson(LMC_AUTO_STORAGE_KEY, {
      enabled: lmcAutoEnabled,
      autoRemove: lmcAutoRemoveEnabled,
      viewFilter: lmcViewFilterEnabled,
      wards: Object.keys(lmcEnabledWards).map(Number),
    });
  }

  function setLmcAutoEnabled(enabled) {
    lmcAutoEnabled = !!enabled;
    saveLmcAutoState();
    if (lmcAutoEnabled) {
      setLmcStatus('Scanning viewport…');
      scheduleLmcViewportUpdate();
    } else {
      setLmcStatus('Disabled');
    }
  }

  function setLmcAutoRemoveEnabled(enabled) {
    lmcAutoRemoveEnabled = !!enabled;
    saveLmcAutoState();
    if (lmcAutoEnabled) scheduleLmcViewportUpdate();
  }

  /** Ticking a ward queues it for loading; unticking removes its layers immediately. */
  async function setLmcWardEnabled(ward, enabled) {
    ward = Number(ward);
    if (enabled) {
      lmcEnabledWards[ward] = true;
    } else {
      delete lmcEnabledWards[ward];
    }
    saveLmcAutoState();

    if (!enabled) {
      var names = Array.from(lmcActiveLayers.entries())
        .filter(function (entry) {
          return entry[1].ward === ward;
        })
        .map(function (entry) {
          return entry[0];
        });
      for (var i = 0; i < names.length; i++) {
        await removeLmcLayer(names[i]);
      }
    }

    if (lmcAutoEnabled) scheduleLmcViewportUpdate();
    else if (!enabled) setLmcStatus('Ward ' + ward + ' layers removed');
  }

  /** Removes every Lalitpur HN ward layer (the LMC card's "Clear" button), leaving
   *  unrelated feature layers such as Nepal GIS layers untouched. */
  async function clearLmcViewportLayers() {
    // Union of lmcActiveLayers and any LMC_Ward_* entry still in loadedGeoJSONLayers so
    // untracked LMC layers are cleaned up too without touching Nepal GIS (NP_*) layers.
    var nameSet = new Set(lmcActiveLayers.keys());
    loadedGeoJSONLayers.forEach(function (info) {
      if (info && typeof info.name === 'string' && info.name.indexOf('LMC_Ward_') === 0) {
        nameSet.add(info.name);
      }
    });
    var names = Array.from(nameSet);
    for (var i = 0; i < names.length; i++) {
      await removeLmcLayer(names[i]);
    }
    setLmcStatus(names.length > 0 ? 'Cleared ' + names.length + ' layer(s)' : 'Nothing to clear');
    if (names.length > 0) {
      WazeToastr.Alerts.success(scriptName, 'Removed ' + names.length + ' Lalitpur ward layer(s)', false, false, 2000);
    }
  }

  /** Safe fetch-before-overwrite refresh for cached/ticked LMC wards in IndexedDB 3. */
  async function refreshLmcCache() {
    var wardSet = new Set(Object.keys(lmcEnabledWards).map(Number));
    var keys = await idbCacheGetAllKeys(LMC_CACHE_STORE);
    keys.forEach(function (k) {
      var m = /^lmc:(\d+):(buildings|boundary)$/.exec(String(k));
      if (m) wardSet.add(Number(m[1]));
    });
    var wards = Array.from(wardSet).filter(function (w) { return w >= 1 && w <= LMC_WARD_COUNT; });
    if (wards.length === 0) {
      setLmcStatus('Nothing cached or ticked to refresh');
      return;
    }
    var updated = 0;
    var failed = 0;
    for (var i = 0; i < wards.length; i++) {
      var ward = wards[i];
      setLmcStatus('Refreshing LMC cache (' + (i + 1) + '/' + wards.length + ')…');
      for (var j = 0; j < 2; j++) {
        var kind = j === 0 ? 'buildings' : 'boundary';
        var url = (kind === 'buildings' ? LMC_BUILDING_URL : LMC_BOUNDARY_URL) + ward;
        var cacheKey = 'lmc:' + ward + ':' + kind;
        try {
          var fresh = await fetchGeoJson(url);
          if (fresh && fresh.features && fresh.features.length > 0) {
            await idbCachePut(LMC_CACHE_STORE, { key: cacheKey, ts: Date.now(), data: fresh }, 0);
            updated++;
            var layerName = lmcLayerName(ward, kind);
            if (findGeoJsonLayer(layerName)) {
              await removeLmcLayer(layerName);
              await createGeoJSONLayer(fresh, layerName, ward, kind);
              lmcActiveLayers.set(layerName, {
                ward: ward,
                kind: kind,
                bbox: (lmcWardBboxes && lmcWardBboxes[ward]) || null,
                lastSeen: Date.now(),
              });
            }
          } else {
            failed++;
          }
        } catch (e) {
          failed++;
          console.warn(scriptName + ': LMC refresh failed for ward ' + ward + ' ' + kind + ' (keeping cached copy)', e);
        }
      }
    }
    var meta = await idbCacheGetMeta(LMC_CACHE_STORE);
    var dateSuffix = meta.latestTs ? ' · Cached ' + formatCacheDate(meta.latestTs) : '';
    setLmcStatus('Refreshed ' + updated + ' item(s)' + (failed ? ', ' + failed + ' failed (kept cached)' : '') + dateSuffix);
    if (failed > 0 && updated === 0) {
      WazeToastr.Alerts.warning(scriptName, 'LMC server unreachable — kept existing cached data.', false, false, 4000);
    } else if (failed > 0) {
      WazeToastr.Alerts.warning(scriptName, 'LMC cache: updated ' + updated + ', ' + failed + ' failed (cached copies kept).', false, false, 4000);
    } else {
      WazeToastr.Alerts.success(scriptName, 'Refreshed ' + updated + ' LMC ward dataset(s) in IndexedDB.', false, false, 2500);
    }
  }

  /* ------------------------------------------------------------------
     "KMC GIS Layers" (gis.kathmandu.gov.np)
     8 vector layers (JSON + WKT), 2 Mapbox Vector Tile layers (MVT at z=17),
     and 1 House Numbers layer (8-char Plus Code cells), all stored permanently
     in IndexedDB 3 ('kmc' store, no TTL) with safe fetch-before-overwrite refresh.
     ------------------------------------------------------------------ */
  var KMC_AUTO_STORAGE_KEY = NPW_STORAGE.kmcAuto;
  var KMC_CATEGORY_NAME = 'KMC GIS Layers';
  var KMC_WARD_COUNT = 32;
  var KMC_TILE_ZOOM = 17;
  var KMC_TILE_MIN_MAP_ZOOM = 16;
  var KMC_MAX_TILES_PER_VIEW = 25;
  var KMC_HN_LAYER_NAME = 'KMC_House_Numbers';
  var KMC_HN_MIN_MAP_ZOOM = 17;
  var KMC_HN_MAX_CELLS_PER_VIEW = 25;
  var KMC_DEBOUNCE_MS = 450;
  var KMC_BBOX = [85.25, 27.65, 85.39, 27.77]; // [minLon, minLat, maxLon, maxLat]
  var KMC_VECTOR_BASE = 'https://gis.kathmandu.gov.np/api/v1/vector/layers/';
  var KMC_WARD_GEOM_URL = 'https://gis.kathmandu.gov.np/api/v1/palika_profile/ward_geometries';
  var KMC_BUILDING_TILE_BASE = 'https://gis.kathmandu.gov.np/api/v1/raster/building_vector_tile/';
  var KMC_ROAD_TILE_BASE = 'https://gis.kathmandu.gov.np/api/v1/raster/road_vector_tile/';

  var KMC_LAYERS = [
    { key: 'ward_geometries', kind: 'vector', url: KMC_WARD_GEOM_URL, cacheKey: 'kmc:ward_geometries', label: 'Ward Boundaries (1-32)', layerName: 'KMC_Ward_Boundaries', layerType: 'kmc_poi', color: '#080808', fillOpacity: 0.00 },
    { key: 'school',       id: 1, kind: 'vector', label: 'School',                layerName: 'KMC_School',       layerType: 'kmc_school',      color: '#ca8a04', fillOpacity: 0.18 },
    { key: 'hotels',       id: 2, kind: 'vector', label: 'Hotels',                layerName: 'KMC_Hotels',       layerType: 'kmc_hotel',       color: '#0f56a8', fillOpacity: 0.18 },
    { key: 'parkings',     id: 3, kind: 'vector', label: 'Parkings',              layerName: 'KMC_Parkings',     layerType: 'kmc_parking',     color: '#0369a1', fillOpacity: 0.18 },
    { key: 'parks',        id: 4, kind: 'vector', label: 'Parks',                 layerName: 'KMC_Parks',        layerType: 'kmc_park',        color: '#15803d', fillOpacity: 0.20 },
    { key: 'ward_offices', id: 5, kind: 'vector', label: 'Ward Office Locations', layerName: 'KMC_Ward_Offices', layerType: 'kmc_ward_office', color: '#7c3aed', fillOpacity: 0.25 },
    { key: 'toilets',      id: 7, kind: 'vector', label: 'Toilets',               layerName: 'KMC_Toilets',      layerType: 'kmc_poi',         color: '#00ACC1', fillOpacity: 0.25 },
    { key: 'hospitals',    id: 8, kind: 'vector', label: 'Hospitals',             layerName: 'KMC_Hospitals',    layerType: 'kmc_hospital',    color: '#dc2626', fillOpacity: 0.25 },
    { key: 'buildings',    kind: 'mvt', tileType: 'building', label: 'Buildings (z17)', layerName: 'KMC_Buildings', layerType: 'kmc_building', color: '#1202a5', fillOpacity: 0.00 },
    { key: 'roads',        kind: 'mvt', tileType: 'road',     label: 'Roads (z17)',     layerName: 'KMC_Roads',     layerType: 'kmc_road',     color: '#3949AB', fillOpacity: 0 },
    { key: 'house_numbers', kind: 'house_numbers', label: 'House Numbers', layerName: KMC_HN_LAYER_NAME, layerType: 'kmc_house_numbers', color: '#00BFA5', fillOpacity: 0.2 },
  ];

  var kmcEnabledLayers = {};
  var kmcBuildingAllWards = true;
  var kmcEnabledBuildingWards = {};
  var kmcGroupOpacity = 1;
  var kmcDecodedTileCache = new Map(); // cacheKey -> GeoJSON Feature[]
  var kmcLastHnCellsKey = '';
  var kmcViewportTimer = null;
  var kmcViewportRunning = false;
  var kmcViewportPending = false;
  var kmcLayerCheckboxes = {};

  function loadKmcAutoState() {
    var saved = npwLoadJson(KMC_AUTO_STORAGE_KEY, {});
    kmcEnabledLayers = {};
    if (saved.enabledLayers && typeof saved.enabledLayers === 'object') {
      Object.keys(saved.enabledLayers).forEach(function (k) {
        if (saved.enabledLayers[k]) kmcEnabledLayers[k] = true;
      });
    }
    kmcBuildingAllWards = saved.buildingAllWards !== false;
    kmcEnabledBuildingWards = {};
    (saved.buildingWards || []).forEach(function (w) {
      var n = Number(w);
      if (n >= 1 && n <= KMC_WARD_COUNT) kmcEnabledBuildingWards[n] = true;
    });
    var storedOp = loadCategoryOpacity(KMC_CATEGORY_NAME);
    kmcGroupOpacity = storedOp === null ? 1 : storedOp;
  }

  function saveKmcAutoState() {
    npwSaveJson(KMC_AUTO_STORAGE_KEY, {
      enabledLayers: kmcEnabledLayers,
      buildingAllWards: kmcBuildingAllWards,
      buildingWards: Object.keys(kmcEnabledBuildingWards).map(Number),
    });
  }

  function setKmcStatus(text) {
    var el = document.getElementById('kmcAutoStatus');
    if (el) el.textContent = text;
  }

  function kmcLayerDef(key) {
    for (var i = 0; i < KMC_LAYERS.length; i++) {
      if (KMC_LAYERS[i].key === key) return KMC_LAYERS[i];
    }
    return null;
  }

  function kmcStyleAugment(def) {
    return function (state) {
      if (featureStyleStore.overrides[def.layerName]) return;
      state.strokeColor = def.color;
      state.fillOpacity = def.fillOpacity;
      if (def.key === 'roads') {
        state.lineSize = 2;
      } else if (def.key === 'buildings') {
        state.lineSize = 2;
      } else if (def.key === 'house_numbers') {
        state.lineSize = 1;
      }
    };
  }

  function kmcApplyGroupOpacity(opacity) {
    kmcGroupOpacity = opacity;
    KMC_LAYERS.forEach(function (def) {
      if (findGeoJsonLayer(def.layerName)) {
        try {
          wmeSDK.Map.setLayerOpacity({ layerName: def.layerName, opacity: opacity });
        } catch (e) {
          console.warn(scriptName + ': could not set opacity on ' + def.layerName, e);
        }
      }
    });
  }

  /** Parses a WKT geometry string (POINT, LINESTRING, POLYGON, MULTI*) into GeoJSON geometry. */
  function kmcParseWkt(wkt) {
    if (!wkt || typeof wkt !== 'string') return null;
    var s = wkt.trim().replace(/^SRID=\d+;/i, '').trim();
    var m = /^(MULTIPOLYGON|MULTILINESTRING|MULTIPOINT|POLYGON|LINESTRING|POINT)\s*(?:ZM|Z|M)?\s*\(([\s\S]*)\)$/i.exec(s);
    if (!m) return null;
    var type = m[1].toUpperCase();
    var body = m[2].trim();

    function parseCoord(str) {
      var parts = str.trim().split(/\s+/);
      var x = parseFloat(parts[0]);
      var y = parseFloat(parts[1]);
      if (isNaN(x) || isNaN(y)) return null;
      return [x, y];
    }
    function parseCoordList(str) {
      var out = [];
      str.split(',').forEach(function (pair) {
        var c = parseCoord(pair);
        if (c) out.push(c);
      });
      return out;
    }
    function splitTopLevelGroups(str) {
      var groups = [];
      var depth = 0;
      var start = -1;
      for (var i = 0; i < str.length; i++) {
        var ch = str[i];
        if (ch === '(') {
          if (depth === 0) start = i + 1;
          depth++;
        } else if (ch === ')') {
          depth--;
          if (depth === 0 && start !== -1) {
            groups.push(str.slice(start, i));
            start = -1;
          }
        }
      }
      return groups;
    }

    if (type === 'POINT') {
      var pt = parseCoord(body);
      return pt ? { type: 'Point', coordinates: pt } : null;
    }
    if (type === 'MULTIPOINT') {
      var pts = [];
      if (body.indexOf('(') !== -1) {
        splitTopLevelGroups(body).forEach(function (g) {
          var p = parseCoord(g);
          if (p) pts.push(p);
        });
      } else {
        pts = parseCoordList(body);
      }
      return pts.length ? { type: 'MultiPoint', coordinates: pts } : null;
    }
    if (type === 'LINESTRING') {
      var line = parseCoordList(body);
      return line.length >= 2 ? { type: 'LineString', coordinates: line } : null;
    }
    if (type === 'MULTILINESTRING') {
      var lines = splitTopLevelGroups(body).map(parseCoordList).filter(function (l) { return l.length >= 2; });
      return lines.length ? { type: 'MultiLineString', coordinates: lines } : null;
    }
    if (type === 'POLYGON') {
      var rings = splitTopLevelGroups(body).map(parseCoordList).filter(function (r) { return r.length >= 4; });
      return rings.length ? { type: 'Polygon', coordinates: rings } : null;
    }
    if (type === 'MULTIPOLYGON') {
      var polys = splitTopLevelGroups(body)
        .map(function (polyStr) {
          return splitTopLevelGroups(polyStr).map(parseCoordList).filter(function (r) { return r.length >= 4; });
        })
        .filter(function (p) { return p.length > 0; });
      return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
    }
    return null;
  }

  function kmcBuildVectorLabel(def, attr) {
    if (!attr || typeof attr !== 'object') return '';
    if (def.key === 'ward_offices') {
      if (attr.Ward_No === undefined || attr.Ward_No === null) return '';
      var wStr = String(attr.Ward_No).trim();
      return /^\d+$/.test(wStr) ? 'Ward ' + wStr : wStr;
    }
    if (def.key === 'toilets') {
      return String(attr.place_name || attr.status || '').trim();
    }
    if (def.key === 'hospitals') {
      return String(attr.name_en || attr.name_ne || '').trim();
    }
    return String(attr.name || attr['name:en'] || attr.name_en || attr['name:ne'] || attr.name_ne || '').trim();
  }

  function kmcVectorResponseToGeoJson(def, raw) {
    var features = [];
    var list = Array.isArray(raw) ? raw : ((raw && Array.isArray(raw.features)) ? raw.features : []);
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || !item.geom) continue;
      var geom = kmcParseWkt(item.geom);
      if (!geom) continue;
      var props;
      if (def.key === 'ward_geometries') {
        props = {
          id: item.id,
          ward_no: item.ward_no,
          numbering_status: item.numbering_status,
          area: item.area,
          timestamp: item.timestamp,
          custom_label: item.ward_no !== undefined && item.ward_no !== null ? 'Ward ' + item.ward_no : '',
        };
      } else {
        props = Object.assign({ id: item.id }, item.attr_data || {});
        props.custom_label = kmcBuildVectorLabel(def, item.attr_data);
      }
      if (geom.type === 'Point' || geom.type === 'MultiPoint') {
        props.__isPoint = true;
      }
      features.push({
        type: 'Feature',
        geometry: geom,
        properties: props,
      });
    }
    return { type: 'FeatureCollection', features: features };
  }

  /** Fetches binary ArrayBuffer via GM_xmlhttpRequest (bypasses CORS). */
  function fetchArrayBuffer(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      GM_xmlhttpRequest({
        method: 'GET',
        url: url,
        responseType: 'arraybuffer',
        timeout: timeoutMs || 20000,
        onload: function (response) {
          if (response.status !== 200) {
            reject(new Error('HTTP ' + response.status + ' for ' + url));
            return;
          }
          resolve(response.response || new ArrayBuffer(0));
        },
        onerror: function () { reject(new Error('Network error for ' + url)); },
        ontimeout: function () { reject(new Error('Timeout for ' + url)); },
      });
    });
  }

  /** Self-contained Mapbox Vector Tile v2 (Protobuf) -> GeoJSON Feature[] decoder. */
  function kmcDecodeMvtToFeatures(arrayBuffer, z, x, y, tileType) {
    if (!arrayBuffer || arrayBuffer.byteLength === 0) return [];
    var data = new Uint8Array(arrayBuffer);
    var view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    var pos = 0;
    var decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;

    function readVarint() {
      var val = 0;
      var shift = 0;
      while (pos < data.length) {
        var b = data[pos++];
        val += (b & 0x7f) * Math.pow(2, shift);
        if ((b & 0x80) === 0) return val;
        shift += 7;
      }
      return val;
    }
    function readSInt() {
      var v = readVarint();
      return v % 2 === 1 ? -((v + 1) / 2) : v / 2;
    }
    function readString(len) {
      var slice = data.subarray(pos, pos + len);
      pos += len;
      if (decoder) return decoder.decode(slice);
      var str = '';
      for (var i = 0; i < slice.length; i++) str += String.fromCharCode(slice[i]);
      return str;
    }
    function skip(wire) {
      if (wire === 0) readVarint();
      else if (wire === 1) pos += 8;
      else if (wire === 2) { var l = readVarint(); pos += l; }
      else if (wire === 5) pos += 4;
    }
    function readValue(end) {
      var v = null;
      while (pos < end) {
        var tag = readVarint(), fn = tag >>> 3, wire = tag & 7;
        if (fn === 1 && wire === 2) v = readString(readVarint());
        else if (fn === 2 && wire === 5) { v = view.getFloat32(pos, true); pos += 4; }
        else if (fn === 3 && wire === 1) { v = view.getFloat64(pos, true); pos += 8; }
        else if (fn === 4 && wire === 0) v = readVarint();
        else if (fn === 5 && wire === 0) v = readVarint();
        else if (fn === 6 && wire === 0) v = readSInt();
        else if (fn === 7 && wire === 0) v = !!readVarint();
        else skip(wire);
      }
      return v;
    }
    function readLayer(end) {
      var layer = { name: '', extent: 4096, keys: [], values: [], features: [] };
      while (pos < end) {
        var tag = readVarint(), fn = tag >>> 3, wire = tag & 7;
        if (fn === 1 && wire === 2) layer.name = readString(readVarint());
        else if (fn === 2 && wire === 2) {
          var fLen = readVarint();
          var fEnd = pos + fLen;
          var feat = { id: null, tags: [], type: 0, geom: [] };
          while (pos < fEnd) {
            var ft = readVarint(), ffn = ft >>> 3, fw = ft & 7;
            if (ffn === 1 && fw === 0) feat.id = readVarint();
            else if (ffn === 2 && fw === 2) { var tLen = readVarint(); var te = pos + tLen; while (pos < te) feat.tags.push(readVarint()); }
            else if (ffn === 3 && fw === 0) feat.type = readVarint();
            else if (ffn === 4 && fw === 2) { var gLen = readVarint(); var ge = pos + gLen; while (pos < ge) feat.geom.push(readVarint()); }
            else skip(fw);
          }
          layer.features.push(feat);
        }
        else if (fn === 3 && wire === 2) layer.keys.push(readString(readVarint()));
        else if (fn === 4 && wire === 2) { var vl = readVarint(); layer.values.push(readValue(pos + vl)); }
        else if (fn === 5 && wire === 0) layer.extent = readVarint();
        else skip(wire);
      }
      return layer;
    }

    var layers = [];
    while (pos < data.length) {
      var tag = readVarint(), fn = tag >>> 3, wire = tag & 7;
      if (fn === 3 && wire === 2) {
        var lLen = readVarint();
        layers.push(readLayer(pos + lLen));
      } else {
        skip(wire);
      }
    }

    var n = Math.pow(2, z);
    function tilePtToLonLat(px, py, extent) {
      var lon = ((x + px / extent) / n) * 360 - 180;
      var yMerc = Math.PI - (2 * Math.PI * (y + py / extent)) / n;
      var lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(yMerc) - Math.exp(-yMerc)));
      return [lon, lat];
    }
    function signedArea(ring) {
      var area = 0;
      for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        area += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
      }
      return area;
    }

    var out = [];
    layers.forEach(function (layer) {
      var extent = layer.extent || 4096;
      layer.features.forEach(function (feat) {
        var geomInts = feat.geom;
        var rings = [];
        var ring = null;
        var cx = 0;
        var cy = 0;
        var gi = 0;
        while (gi < geomInts.length) {
          var cmdInt = geomInts[gi++];
          var cmd = cmdInt & 0x7;
          var count = cmdInt >>> 3;
          if (cmd === 1) { // MoveTo
            for (var c = 0; c < count; c++) {
              var dx = geomInts[gi++];
              var dy = geomInts[gi++];
              cx += (dx & 1) ? -((dx + 1) / 2) : (dx / 2);
              cy += (dy & 1) ? -((dy + 1) / 2) : (dy / 2);
              ring = [[cx, cy]];
              rings.push(ring);
            }
          } else if (cmd === 2) { // LineTo
            for (var c2 = 0; c2 < count; c2++) {
              var dx2 = geomInts[gi++];
              var dy2 = geomInts[gi++];
              cx += (dx2 & 1) ? -((dx2 + 1) / 2) : (dx2 / 2);
              cy += (dy2 & 1) ? -((dy2 + 1) / 2) : (dy2 / 2);
              if (ring) ring.push([cx, cy]);
            }
          } else if (cmd === 7) { // ClosePath
            if (ring && ring.length > 0) {
              var first = ring[0];
              var last = ring[ring.length - 1];
              if (first[0] !== last[0] || first[1] !== last[1]) {
                ring.push([first[0], first[1]]);
              }
            }
          }
        }

        var geometry = null;
        if (feat.type === 1) { // Point
          var pts = rings.map(function (r) { return tilePtToLonLat(r[0][0], r[0][1], extent); });
          if (pts.length === 1) geometry = { type: 'Point', coordinates: pts[0] };
          else if (pts.length > 1) geometry = { type: 'MultiPoint', coordinates: pts };
        } else if (feat.type === 2) { // LineString
          var lines = rings
            .filter(function (r) { return r.length >= 2; })
            .map(function (r) { return r.map(function (p) { return tilePtToLonLat(p[0], p[1], extent); }); });
          if (lines.length === 1) geometry = { type: 'LineString', coordinates: lines[0] };
          else if (lines.length > 1) geometry = { type: 'MultiLineString', coordinates: lines };
        } else if (feat.type === 3) { // Polygon
          var polygons = [];
          var currentPoly = null;
          rings.forEach(function (r) {
            if (r.length < 4) return;
            var area = signedArea(r);
            var geoRing = r.map(function (p) { return tilePtToLonLat(p[0], p[1], extent); });
            if (area > 0 || !currentPoly) {
              currentPoly = [geoRing];
              polygons.push(currentPoly);
            } else {
              currentPoly.push(geoRing);
            }
          });
          if (polygons.length === 1) geometry = { type: 'Polygon', coordinates: polygons[0] };
          else if (polygons.length > 1) geometry = { type: 'MultiPolygon', coordinates: polygons };
        }
        if (!geometry) return;

        var props = {};
        for (var ti = 0; ti + 1 < feat.tags.length; ti += 2) {
          var k = layer.keys[feat.tags[ti]];
          var v = layer.values[feat.tags[ti + 1]];
          if (k !== undefined) props[k] = v;
        }
        if (tileType === 'road') {
          var roadLabelParts = [];
          if (props.road_type) roadLabelParts.push(String(props.road_type));
          if (props.road_width !== undefined && props.road_width !== null && props.road_width !== '') {
            roadLabelParts.push(props.road_width + 'm');
          }
          props.custom_label = roadLabelParts.join(' ');
        } else if (tileType === 'building') {
          props.custom_label = props.floor ? String(props.floor) + 'F' : '';
        }
        out.push({ type: 'Feature', geometry: geometry, properties: props });
      });
    });
    return out;
  }

  function kmcLonLatToTile(lon, lat, z) {
    var n = Math.pow(2, z);
    var x = Math.floor(((lon + 180) / 360) * n);
    var latRad = (lat * Math.PI) / 180;
    var y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
    return [x, y];
  }

  function kmcVisibleTilesForExtent(extent, z) {
    // Intersect viewport with KMC bounding box so panning outside Kathmandu does not query KMC.
    var minLon = Math.max(extent[0], KMC_BBOX[0]);
    var minLat = Math.max(extent[1], KMC_BBOX[1]);
    var maxLon = Math.min(extent[2], KMC_BBOX[2]);
    var maxLat = Math.min(extent[3], KMC_BBOX[3]);
    if (minLon >= maxLon || minLat >= maxLat) return [];
    var tl = kmcLonLatToTile(minLon, maxLat, z);
    var br = kmcLonLatToTile(maxLon, minLat, z);
    var tiles = [];
    for (var tx = tl[0]; tx <= br[0]; tx++) {
      for (var ty = tl[1]; ty <= br[1]; ty++) {
        tiles.push({ z: z, x: tx, y: ty });
      }
    }
    return tiles;
  }

  async function kmcGetTileFeatures(tileType, z, x, y, forceRefresh) {
    var cacheKey = 'kmc:tile:' + tileType + ':' + z + '/' + x + '/' + y;
    if (!forceRefresh && kmcDecodedTileCache.has(cacheKey)) {
      return { features: kmcDecodedTileCache.get(cacheKey), fromCache: true };
    }
    if (!forceRefresh) {
      var cached = await idbCacheGet(KMC_CACHE_STORE, cacheKey, KMC_CACHE_TTL_MS);
      if (cached) {
        var decodedCached = cached.empty ? [] : kmcDecodeMvtToFeatures(cached.buffer, z, x, y, tileType);
        kmcDecodedTileCache.set(cacheKey, decodedCached);
        return { features: decodedCached, fromCache: true };
      }
    }
    var base = tileType === 'building' ? KMC_BUILDING_TILE_BASE : KMC_ROAD_TILE_BASE;
    var url = base + z + '/' + x + '/' + y;
    var buf = await fetchArrayBuffer(url, 20000);
    var isEmpty = !buf || buf.byteLength === 0;
    await idbCachePut(KMC_CACHE_STORE, { key: cacheKey, ts: Date.now(), buffer: buf, empty: isEmpty }, 0);
    var decoded = isEmpty ? [] : kmcDecodeMvtToFeatures(buf, z, x, y, tileType);
    kmcDecodedTileCache.set(cacheKey, decoded);
    return { features: decoded, fromCache: false };
  }

  function kmcVectorCacheKey(def) {
    return def.cacheKey || ('kmc:vector:' + def.id);
  }

  function kmcVectorUrl(def) {
    return def.url || (KMC_VECTOR_BASE + def.id);
  }

  async function kmcLoadVectorLayer(def) {
    if (findGeoJsonLayer(def.layerName)) return;
    var cacheKey = kmcVectorCacheKey(def);
    setKmcStatus('Loading ' + def.label + '…');
    var cached = await idbCacheGet(KMC_CACHE_STORE, cacheKey, KMC_CACHE_TTL_MS);
    var geojson = cached && cached.data ? cached.data : null;
    if (!geojson) {
      var raw = await fetchGeoJson(kmcVectorUrl(def), 30000);
      geojson = kmcVectorResponseToGeoJson(def, raw);
      if (geojson.features.length > 0) {
        await idbCachePut(KMC_CACHE_STORE, { key: cacheKey, ts: Date.now(), data: geojson }, 0);
      }
    }
    if (!geojson.features.length) {
      setKmcStatus(def.label + ': 0 features');
      return;
    }
    // Prepare features for rendering: tag points with __isPoint, and for icon layers
    // also add a centroid Point for every Polygon/MultiPolygon so BOTH the polygon
    // and its SVG icon are displayed (without duplicating labels).
    var hasIcon = !!KMC_ICON_BY_TYPE[def.layerType];
    var renderFeatures = [];
    geojson.features.forEach(function (f) {
      if (!f || !f.geometry || !f.geometry.coordinates) return;
      var gType = f.geometry.type;
      var props = Object.assign({}, f.properties || {});
      if (gType === 'Point' || gType === 'MultiPoint') {
        props.__isPoint = true;
        renderFeatures.push({ type: 'Feature', geometry: f.geometry, properties: props });
        return;
      }
      if (hasIcon && (gType === 'Polygon' || gType === 'MultiPolygon')) {
        var box = lmcBboxOfCoordinates(f.geometry.coordinates);
        var label = props.custom_label || '';
        var polyProps = Object.assign({}, props, { custom_label: '' });
        renderFeatures.push({ type: 'Feature', geometry: f.geometry, properties: polyProps });
        if (box) {
          var cx = (box[0] + box[2]) / 2;
          var cy = (box[1] + box[3]) / 2;
          renderFeatures.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [cx, cy] },
            properties: Object.assign({}, props, { custom_label: label, __isPoint: true }),
          });
        }
        return;
      }
      renderFeatures.push({ type: 'Feature', geometry: f.geometry, properties: props });
    });
    var renderCollection = { type: 'FeatureCollection', features: renderFeatures };
    layerStyleAugments[def.layerName] = kmcStyleAugment(def);
    try {
      await createGeoJSONLayer(renderCollection, def.layerName, def.label, def.layerType);
      await wmeSDK.Map.setLayerOpacity({ layerName: def.layerName, opacity: kmcGroupOpacity });
    } catch (e) {
      delete layerStyleAugments[def.layerName];
      throw e;
    }
    await kmcUpdateIdleStatus();
  }

  async function kmcReplaceLayerFeaturesInPlace(layerInfo, rawFeatures) {
    var layerName = layerInfo.name;
    var sdkFeatures = [];
    rawFeatures.forEach(function (feature, index) {
      if (!feature || !feature.geometry || !feature.geometry.coordinates) return;
      var geometry = {
        type: feature.geometry.type,
        coordinates: removeZCoordinates(feature.geometry.coordinates),
      };
      var properties = Object.assign({}, feature.properties || {});
      postalAnnotateFeature(properties);
      var featureBboxBox = lmcBboxOfCoordinates(geometry.coordinates);
      if (featureBboxBox) properties.__bbox = featureBboxBox;
      sdkFeatures.push({
        id: layerName + '_' + index,
        type: 'Feature',
        geometry: geometry,
        properties: properties,
      });
    });

    var existingOffset = geoJsonLayerOffsets[layerName];
    if (existingOffset && (existingOffset.x || existingOffset.y)) {
      translateGeoJsonFeatures(sdkFeatures, existingOffset.x, existingOffset.y);
    }

    try {
      await wmeSDK.Map.removeAllFeaturesFromLayer({ layerName: layerName });
    } catch (e) {
      // Ignore if already empty.
    }

    var viewBox = lmcViewFilterEnabled ? await paddedViewBox() : null;
    var featuresOnLayer = viewBox
      ? sdkFeatures.filter(function (feature) {
          var box = featureBbox(feature);
          return !box || lmcBboxesIntersect(viewBox, box);
        })
      : sdkFeatures;
    if (viewBox) {
      var layerIds = {};
      featuresOnLayer.forEach(function (feature) {
        layerIds[feature.id] = true;
      });
      lmcLayerWindows[layerName] = { box: viewBox.slice(), ids: layerIds };
    } else {
      delete lmcLayerWindows[layerName];
    }

    layerInfo.sdkFeatures = sdkFeatures;
    if (featuresOnLayer.length > 0) {
      await wmeSDK.Map.dangerouslyAddFeaturesToLayerWithoutValidation({
        features: featuresOnLayer,
        layerName: layerName,
      });
    }
  }

  async function kmcUpdateMvtLayer(def, extent, zoom) {
    if (!kmcEnabledLayers[def.key]) {
      if (findGeoJsonLayer(def.layerName)) await removeLmcLayer(def.layerName);
      return { tiles: 0, features: 0, zoomBlocked: false };
    }
    if (zoom < KMC_TILE_MIN_MAP_ZOOM) {
      return { tiles: 0, features: 0, zoomBlocked: true };
    }
    var tiles = kmcVisibleTilesForExtent(extent, KMC_TILE_ZOOM);
    if (tiles.length === 0) {
      return { tiles: 0, features: 0, zoomBlocked: false };
    }
    if (tiles.length > KMC_MAX_TILES_PER_VIEW) {
      tiles = tiles.slice(0, KMC_MAX_TILES_PER_VIEW);
    }

    var allFeatures = [];
    for (var i = 0; i < tiles.length; i++) {
      var t = tiles[i];
      if (!kmcEnabledLayers[def.key]) return { tiles: 0, features: 0, zoomBlocked: false };
      setKmcStatus('Loading ' + def.label + ': ' + (i + 1) + '/' + tiles.length + ' tile(s)…');
      try {
        var res = await kmcGetTileFeatures(def.tileType, t.z, t.x, t.y, false);
        if (res.features.length > 0) {
          for (var j = 0; j < res.features.length; j++) {
            var f = res.features[j];
            if (def.tileType === 'building' && !kmcBuildingAllWards) {
              var wNo = Number(f.properties && f.properties.ward_no);
              if (!kmcEnabledBuildingWards[wNo]) continue;
            }
            allFeatures.push(f);
          }
        }
      } catch (e) {
        console.warn(scriptName + ': KMC tile failed ' + def.tileType + ' ' + t.z + '/' + t.x + '/' + t.y, e);
      }
    }

    var existingLayer = findGeoJsonLayer(def.layerName);
    if (kmcEnabledLayers[def.key]) {
      if (existingLayer) {
        await kmcReplaceLayerFeaturesInPlace(existingLayer, allFeatures);
      } else if (allFeatures.length > 0) {
        layerStyleAugments[def.layerName] = kmcStyleAugment(def);
        try {
          await createGeoJSONLayer(
            { type: 'FeatureCollection', features: allFeatures },
            def.layerName,
            def.label,
            def.layerType
          );
          await wmeSDK.Map.setLayerOpacity({ layerName: def.layerName, opacity: kmcGroupOpacity });
        } catch (e) {
          delete layerStyleAugments[def.layerName];
          throw e;
        }
      }
    } else if (existingLayer) {
      await removeLmcLayer(def.layerName);
    }
    return { tiles: tiles.length, features: allFeatures.length, zoomBlocked: false };
  }

  function kmcHasViewportLayerEnabled() {
    return !!(kmcEnabledLayers.buildings || kmcEnabledLayers.roads || kmcEnabledLayers.house_numbers);
  }

  function kmcVisiblePlusCodesForExtent(extent, center) {
    var minLon = Math.max(extent[0], KMC_BBOX[0]);
    var minLat = Math.max(extent[1], KMC_BBOX[1]);
    var maxLon = Math.min(extent[2], KMC_BBOX[2]);
    var maxLat = Math.min(extent[3], KMC_BBOX[3]);
    if (minLon >= maxLon || minLat >= maxLat) return [];
    var minLatIdx = Math.floor((minLat + 90) * 400);
    var maxLatIdx = Math.floor((maxLat + 90) * 400);
    var minLonIdx = Math.floor((minLon + 180) * 400);
    var maxLonIdx = Math.floor((maxLon + 180) * 400);
    var centerLat = center && !isNaN(Number(center.lat)) ? Number(center.lat) : (minLat + maxLat) / 2;
    var centerLon = center && !isNaN(Number(center.lon)) ? Number(center.lon) : (minLon + maxLon) / 2;
    var cells = [];
    for (var latIdx = minLatIdx; latIdx <= maxLatIdx; latIdx++) {
      var cellLat = (latIdx + 0.5) / 400 - 90;
      for (var lonIdx = minLonIdx; lonIdx <= maxLonIdx; lonIdx++) {
        var cellLon = (lonIdx + 0.5) / 400 - 180;
        var dLat = cellLat - centerLat;
        var dLon = cellLon - centerLon;
        cells.push({
          code: kmcEncodePlusCode8(cellLat, cellLon),
          distSq: dLat * dLat + dLon * dLon,
        });
      }
    }
    cells.sort(function (a, b) { return a.distSq - b.distSq; });
    if (cells.length > KMC_HN_MAX_CELLS_PER_VIEW) {
      cells = cells.slice(0, KMC_HN_MAX_CELLS_PER_VIEW);
    }
    return cells.map(function (c) { return c.code; });
  }

  async function kmcUpdateHouseNumbersLayer(def, extent, zoom, center) {
    if (!kmcEnabledLayers[def.key]) {
      if (findGeoJsonLayer(def.layerName)) await removeLmcLayer(def.layerName);
      kmcLastHnCellsKey = '';
      return { cells: 0, features: 0, zoomBlocked: false };
    }
    if (zoom < KMC_HN_MIN_MAP_ZOOM) {
      return { cells: 0, features: 0, zoomBlocked: true };
    }
    var cells = kmcVisiblePlusCodesForExtent(extent, center);
    if (cells.length === 0) {
      return { cells: 0, features: 0, zoomBlocked: false };
    }
    var cellsKey = cells.slice().sort().join(',');
    var existingLayer = findGeoJsonLayer(def.layerName);
    if (existingLayer && cellsKey === kmcLastHnCellsKey) {
      return {
        cells: cells.length,
        features: (existingLayer.sdkFeatures && existingLayer.sdkFeatures.length) || 0,
        zoomBlocked: false,
      };
    }

    var allFeatures = [];
    var seen = {};
    var hadError = false;
    for (var i = 0; i < cells.length; i++) {
      var code8 = cells[i];
      if (!kmcEnabledLayers[def.key]) return { cells: 0, features: 0, zoomBlocked: false };
      setKmcStatus('Loading ' + def.label + ': ' + (i + 1) + '/' + cells.length + ' cell(s)…');
      try {
        var recs = await kmcFetchPlusCodeCell(code8, false);
        for (var j = 0; j < recs.length; j++) {
          var r = recs[j];
          var lat = Number(r.lat_field);
          var lon = Number(r.long_field);
          if (isNaN(lat) || isNaN(lon)) continue;
          var dedupKey = (r.building_id !== undefined && r.building_id !== null)
            ? 'b:' + r.building_id
            : (r.id !== undefined && r.id !== null ? 'i:' + r.id : null);
          if (dedupKey) {
            if (seen[dedupKey]) continue;
            seen[dedupKey] = true;
          }
          var houseNo = r.house_no !== null && r.house_no !== undefined ? String(r.house_no).trim() : '';
          var roadEn = r.road && r.road.road_name_en ? String(r.road.road_name_en).trim() : '';
          var labelParts = [];
          if (houseNo) labelParts.push(houseNo);
          if (roadEn) labelParts.push(roadEn);
          allFeatures.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [lon, lat] },
            properties: {
              id: r.id,
              building_id: r.building_id,
              house_no: r.house_no,
              road_name_en: roadEn,
              custom_label: labelParts.join('\n'),
            },
          });
        }
      } catch (e) {
        hadError = true;
        console.warn(scriptName + ': KMC house number cell failed ' + code8, e);
      }
    }

    existingLayer = findGeoJsonLayer(def.layerName);
    if (kmcEnabledLayers[def.key]) {
      if (existingLayer) {
        await kmcReplaceLayerFeaturesInPlace(existingLayer, allFeatures);
      } else if (allFeatures.length > 0) {
        layerStyleAugments[def.layerName] = kmcStyleAugment(def);
        try {
          await createGeoJSONLayer(
            { type: 'FeatureCollection', features: allFeatures },
            def.layerName,
            'KMC House Numbers',
            def.layerType
          );
          await wmeSDK.Map.setLayerOpacity({ layerName: def.layerName, opacity: kmcGroupOpacity });
        } catch (e) {
          delete layerStyleAugments[def.layerName];
          throw e;
        }
      }
      kmcLastHnCellsKey = hadError ? '' : cellsKey;
    } else if (existingLayer) {
      await removeLmcLayer(def.layerName);
      kmcLastHnCellsKey = '';
    }
    return { cells: cells.length, features: allFeatures.length, zoomBlocked: false };
  }

  async function kmcUpdateIdleStatus() {
    var activeCount = KMC_LAYERS.filter(function (d) { return !!kmcEnabledLayers[d.key]; }).length;
    var meta = await idbCacheGetMeta(KMC_CACHE_STORE);
    var datePart = meta.latestTs ? ' · Cached ' + formatCacheDate(meta.latestTs) : '';
    if (activeCount === 0) {
      setKmcStatus(meta.count > 0 ? 'Idle (' + meta.count + ' cached)' + datePart : 'Disabled');
      return;
    }
    var mvtOn = !!kmcEnabledLayers.buildings || !!kmcEnabledLayers.roads;
    var hnOn = !!kmcEnabledLayers.house_numbers;
    var zoom = wmeSDK && wmeSDK.Map ? await wmeSDK.Map.getZoomLevel() : 0;
    var zoomHints = [];
    if (mvtOn && zoom < KMC_TILE_MIN_MAP_ZOOM) {
      zoomHints.push('Zoom ' + KMC_TILE_MIN_MAP_ZOOM + '+ for Buildings/Roads');
    }
    if (hnOn && zoom < KMC_HN_MIN_MAP_ZOOM) {
      zoomHints.push('Zoom ' + KMC_HN_MIN_MAP_ZOOM + '+ for House Numbers');
    }
    if (zoomHints.length > 0) {
      setKmcStatus(activeCount + ' layer(s) on · ' + zoomHints.join(', ') + datePart);
      return;
    }
    setKmcStatus(activeCount + ' layer(s) active' + datePart);
  }

  async function updateKmcViewportLayers() {
    if (!kmcHasViewportLayerEnabled()) {
      await kmcUpdateIdleStatus();
      return;
    }
    if (kmcViewportRunning) {
      kmcViewportPending = true;
      return;
    }
    kmcViewportRunning = true;
    try {
      var extent = await wmeSDK.Map.getMapExtent();
      var zoom = await wmeSDK.Map.getZoomLevel();
      if (kmcEnabledLayers.buildings) {
        await kmcUpdateMvtLayer(kmcLayerDef('buildings'), extent, zoom);
      }
      if (kmcEnabledLayers.roads) {
        await kmcUpdateMvtLayer(kmcLayerDef('roads'), extent, zoom);
      }
      if (kmcEnabledLayers.house_numbers) {
        var center = await wmeSDK.Map.getMapCenter();
        await kmcUpdateHouseNumbersLayer(kmcLayerDef('house_numbers'), extent, zoom, center);
      }
      await kmcUpdateIdleStatus();
    } catch (e) {
      console.error(scriptName + ': KMC viewport update failed', e);
      setKmcStatus('Update error (see console)');
    } finally {
      kmcViewportRunning = false;
      if (kmcViewportPending) {
        kmcViewportPending = false;
        scheduleKmcViewportUpdate();
      }
    }
  }

  function scheduleKmcViewportUpdate() {
    if (!kmcHasViewportLayerEnabled()) return;
    clearTimeout(kmcViewportTimer);
    kmcViewportTimer = setTimeout(function () {
      kmcViewportTimer = null;
      updateKmcViewportLayers();
    }, KMC_DEBOUNCE_MS);
  }

  async function setKmcLayerEnabled(key, enabled) {
    var def = kmcLayerDef(key);
    if (!def) return;
    if (enabled) kmcEnabledLayers[key] = true;
    else delete kmcEnabledLayers[key];
    saveKmcAutoState();
    categoryCountRefreshers.forEach(function (refresh) { refresh(); });

    if (!enabled) {
      if (key === 'house_numbers') kmcLastHnCellsKey = '';
      if (findGeoJsonLayer(def.layerName)) await removeLmcLayer(def.layerName);
      await kmcUpdateIdleStatus();
      return;
    }
    try {
      if (def.kind === 'vector') {
        await kmcLoadVectorLayer(def);
      } else {
        scheduleKmcViewportUpdate();
      }
    } catch (e) {
      console.error(scriptName + ': failed to load KMC ' + def.label, e);
      setKmcStatus('Failed to load ' + def.label);
    }
  }

  function restoreKmcEnabledLayers() {
    KMC_LAYERS.forEach(function (def) {
      if (!kmcEnabledLayers[def.key]) return;
      if (def.kind === 'vector') {
        kmcLoadVectorLayer(def).catch(function (e) {
          console.warn(scriptName + ': KMC restore failed for ' + def.label, e);
        });
      }
    });
    if (kmcHasViewportLayerEnabled()) {
      scheduleKmcViewportUpdate();
    } else {
      kmcUpdateIdleStatus();
    }
  }

  async function clearKmcLayers() {
    var removed = 0;
    for (var i = 0; i < KMC_LAYERS.length; i++) {
      var def = KMC_LAYERS[i];
      delete kmcEnabledLayers[def.key];
      if (kmcLayerCheckboxes[def.key]) kmcLayerCheckboxes[def.key].checked = false;
      if (findGeoJsonLayer(def.layerName)) {
        await removeLmcLayer(def.layerName);
        removed++;
      }
    }
    kmcLastHnCellsKey = '';
    if (findGeoJsonLayer(KMC_HIGHLIGHT_LAYER_NAME)) {
      await removeLmcLayer(KMC_HIGHLIGHT_LAYER_NAME);
      removed++;
    }
    saveKmcAutoState();
    categoryCountRefreshers.forEach(function (refresh) { refresh(); });
    await kmcUpdateIdleStatus();
    if (removed > 0) {
      WazeToastr.Alerts.success(scriptName, 'Removed ' + removed + ' KMC GIS layer(s)', false, false, 2000);
    }
  }

  /** Safe fetch-before-overwrite refresh for all cached/enabled KMC items in IndexedDB 3. */
  async function refreshKmcCache() {
    var keys = await idbCacheGetAllKeys(KMC_CACHE_STORE);
    var vectorKeys = new Set();
    var tileList = [];
    var plusCodes = [];
    keys.forEach(function (k) {
      var s = String(k);
      if (/^kmc:vector:\d+$/.test(s) || s === 'kmc:ward_geometries') {
        vectorKeys.add(s);
        return;
      }
      var tm = /^kmc:tile:(building|road):(\d+)\/(\d+)\/(\d+)$/.exec(s);
      if (tm) { tileList.push({ tileType: tm[1], z: Number(tm[2]), x: Number(tm[3]), y: Number(tm[4]) }); return; }
      var pm = /^kmc:pluscode:([23456789CFGHJMPQRVWX]{8})$/i.exec(s);
      if (pm) { plusCodes.push(pm[1].toUpperCase()); }
    });
    KMC_LAYERS.forEach(function (d) {
      if (d.kind === 'vector' && kmcEnabledLayers[d.key]) vectorKeys.add(kmcVectorCacheKey(d));
    });

    var total = vectorKeys.size + tileList.length + plusCodes.length;
    if (total === 0) {
      setKmcStatus('Nothing cached or enabled to refresh');
      return;
    }

    var updated = 0;
    var failed = 0;
    var done = 0;
    var vecArr = Array.from(vectorKeys);
    for (var i = 0; i < vecArr.length; i++) {
      var vKey = vecArr[i];
      done++;
      var def = KMC_LAYERS.find(function (d) { return d.kind === 'vector' && kmcVectorCacheKey(d) === vKey; });
      if (!def) continue;
      setKmcStatus('Refreshing KMC cache (' + done + '/' + total + '): ' + def.label + '…');
      try {
        var raw = await fetchGeoJson(kmcVectorUrl(def), 30000);
        var geojson = kmcVectorResponseToGeoJson(def, raw);
        if (geojson.features.length > 0) {
          await idbCachePut(KMC_CACHE_STORE, { key: vKey, ts: Date.now(), data: geojson }, 0);
          updated++;
          if (findGeoJsonLayer(def.layerName)) {
            await removeLmcLayer(def.layerName);
            layerStyleAugments[def.layerName] = kmcStyleAugment(def);
            await createGeoJSONLayer(geojson, def.layerName, def.label, def.layerType);
            await wmeSDK.Map.setLayerOpacity({ layerName: def.layerName, opacity: kmcGroupOpacity });
          }
        } else {
          failed++;
        }
      } catch (e) {
        failed++;
        console.warn(scriptName + ': KMC vector refresh failed for ' + def.label + ' (keeping cached copy)', e);
      }
    }

    for (var j = 0; j < tileList.length; j++) {
      var t = tileList[j];
      done++;
      setKmcStatus('Refreshing KMC cache (' + done + '/' + total + ')…');
      try {
        await kmcGetTileFeatures(t.tileType, t.z, t.x, t.y, true);
        updated++;
      } catch (e) {
        failed++;
        console.warn(scriptName + ': KMC tile refresh failed ' + t.tileType + ' ' + t.z + '/' + t.x + '/' + t.y + ' (keeping cached copy)', e);
      }
    }

    for (var p = 0; p < plusCodes.length; p++) {
      done++;
      setKmcStatus('Refreshing KMC cache (' + done + '/' + total + '): ' + plusCodes[p] + '…');
      try {
        await kmcFetchPlusCodeCell(plusCodes[p], true);
        updated++;
      } catch (e) {
        failed++;
        console.warn(scriptName + ': KMC pluscode refresh failed ' + plusCodes[p] + ' (keeping cached copy)', e);
      }
    }

    kmcLastHnCellsKey = '';
    if (kmcHasViewportLayerEnabled()) {
      await updateKmcViewportLayers();
    } else {
      await kmcUpdateIdleStatus();
    }
    if (failed > 0 && updated === 0) {
      WazeToastr.Alerts.warning(scriptName, 'KMC server unreachable — kept existing cached data.', false, false, 4000);
    } else if (failed > 0) {
      WazeToastr.Alerts.warning(scriptName, 'KMC cache: updated ' + updated + ', ' + failed + ' failed (cached copies kept).', false, false, 4000);
    } else {
      WazeToastr.Alerts.success(scriptName, 'Refreshed ' + updated + ' KMC item(s) in IndexedDB.', false, false, 2500);
    }
  }

  /* ------------------------------------------------------------------
     KMC Building House Number & Street Lookup (via 8-char Plus Code)
     KMC's /api/v1/building/ endpoint rejects bare lat/lon/bbox with 401,
     but ?search=<8-char-pluscode> returns all buildings (~275m x 275m cell)
     including house_no, road EN/NE, ward_no, plus_code, and exact lat/lon.
     ------------------------------------------------------------------ */
  var KMC_BUILDING_SEARCH_BASE = 'https://gis.kathmandu.gov.np/api/v1/building/';
  var KMC_HN_DEFAULT_LABEL = '${house_no}\\n${road_name_en}';
  var KMC_HIGHLIGHT_LAYER_NAME = 'KMC_Search_Highlight';
  var KMC_OLC_ALPHABET = '23456789CFGHJMPQRVWX';

  /** Encodes WGS84 (lat, lon) into an 8-character Open Location Code (Plus Code) cell prefix. */
  function kmcEncodePlusCode8(lat, lon) {
    var clampedLat = Math.min(90, Math.max(-90, Number(lat)));
    var normLon = Number(lon);
    while (normLon < -180) normLon += 360;
    while (normLon >= 180) normLon -= 360;
    if (clampedLat === 90) clampedLat = 90 - 0.000125;

    var latVal = Math.floor((clampedLat + 90) * 400);
    var lonVal = Math.floor((normLon + 180) * 400);
    // 4 pairs -> 8 characters (each cell is 1/400 deg ~ 275m x 275m).
    var code = '';
    for (var i = 0; i < 4; i++) {
      var latDigit = latVal % 20;
      var lonDigit = lonVal % 20;
      code = KMC_OLC_ALPHABET.charAt(latDigit) + KMC_OLC_ALPHABET.charAt(lonDigit) + code;
      latVal = Math.floor(latVal / 20);
      lonVal = Math.floor(lonVal / 20);
    }
    return code;
  }

  /** Encodes WGS84 (lat, lon) into a 9-character Plus Code prefix (e.g. "7MV7P869+C", ~14m x 275m). */
  function kmcEncodePlusCode9(lat, lon) {
    var code8 = kmcEncodePlusCode8(lat, lon);
    var clampedLat = Math.min(90, Math.max(-90, Number(lat)));
    if (clampedLat === 90) clampedLat = 90 - 0.000125;
    var latDigit5 = Math.floor((clampedLat + 90) * 8000) % 20;
    return code8 + '+' + KMC_OLC_ALPHABET.charAt(latDigit5);
  }

  /** Fetches building records for an 8-char or 9-char Plus Code (page=1 only; KMC returns 401 on page>=2). */
  async function kmcFetchPlusCodeCell(codeQuery, forceRefresh) {
    var code = String(codeQuery || '').trim().toUpperCase();
    if (code.length < 8) return [];
    var cacheKey = 'kmc:pluscode:' + code;
    if (!forceRefresh) {
      var cached = await idbCacheGet(KMC_CACHE_STORE, cacheKey, KMC_CACHE_TTL_MS);
      if (cached && Array.isArray(cached.data)) return cached.data;
    }
    var url = KMC_BUILDING_SEARCH_BASE + '?search=' + encodeURIComponent(code) + '&page_size=100&page=1';
    var resp = await fetchGeoJson(url, 25000);
    var results = resp && Array.isArray(resp.results) ? resp.results : [];
    await idbCachePut(KMC_CACHE_STORE, { key: cacheKey, ts: Date.now(), data: results }, 0);
    return results;
  }

  function kmcEscapeHtml(str) {
    return String(str === undefined || str === null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function kmcBuildingPopupHtml(rec) {
    var houseNo = rec.house_no || '—';
    var roadEn = rec.road && rec.road.road_name_en ? rec.road.road_name_en : '';
    var roadNe = rec.road && rec.road.road_name_ne ? rec.road.road_name_ne : (rec.metric_address || '');
    var ward = rec.ward_no !== undefined && rec.ward_no !== null ? rec.ward_no : '—';
    var plusCode = rec.plus_code || '—';
    var roof = rec.roof_type || '—';
    var area = rec.plinth_area !== undefined && rec.plinth_area !== null ? rec.plinth_area + ' sq.ft' : '—';
    var copyText = [houseNo, roadEn || roadNe, 'Ward ' + ward].filter(Boolean).join(', ');
    return (
      '<div style="font-size:12px;line-height:1.45;min-width:200px;">' +
      '<div style="font-weight:700;font-size:13px;margin-bottom:4px;color:#0f56a8;">' + kmcEscapeHtml(houseNo) + '</div>' +
      (roadEn ? '<div><b>Road (EN):</b> ' + kmcEscapeHtml(roadEn) + '</div>' : '') +
      (roadNe ? '<div><b>Road (NE):</b> ' + kmcEscapeHtml(roadNe) + '</div>' : '') +
      '<div><b>Ward:</b> ' + kmcEscapeHtml(ward) + ' &nbsp;·&nbsp; <b>Plus:</b> ' + kmcEscapeHtml(plusCode) + '</div>' +
      '<div><b>Roof:</b> ' + kmcEscapeHtml(roof) + ' &nbsp;·&nbsp; <b>Area:</b> ' + kmcEscapeHtml(area) + '</div>' +
      '<button type="button" onclick="navigator.clipboard&&navigator.clipboard.writeText(' +
      JSON.stringify(copyText).replace(/"/g, '&quot;') +
      ')" style="margin-top:6px;padding:3px 8px;border:1px solid #ccc;border-radius:4px;cursor:pointer;font-size:11px;">Copy address</button>' +
      '</div>'
    );
  }

  async function kmcHighlightBuildingRecord(rec, panTo) {
    var lat = Number(rec.lat_field);
    var lon = Number(rec.long_field);
    if (isNaN(lat) || isNaN(lon)) return;
    var bldgOffset = geoJsonLayerOffsets['KMC_Buildings'];
    var dispLon = lon + (bldgOffset ? bldgOffset.x || 0 : 0);
    var dispLat = lat + (bldgOffset ? bldgOffset.y || 0 : 0);

    if (panTo && wmeSDK && wmeSDK.Map) {
      try {
        await wmeSDK.Map.setMapCenter({ lonLat: { lon: dispLon, lat: dispLat } });
        var curZoom = await wmeSDK.Map.getZoomLevel();
        if (curZoom < 19) {
          await wmeSDK.Map.setZoomLevel({ zoomLevel: 19 });
        }
      } catch (e) {
        console.warn(scriptName + ': could not pan to KMC building', e);
      }
    }

    if (findGeoJsonLayer(KMC_HIGHLIGHT_LAYER_NAME)) {
      await removeLmcLayer(KMC_HIGHLIGHT_LAYER_NAME);
    }
    var features = [];
    // If the matching building polygon is currently loaded on KMC_Buildings, highlight it too.
    var bldgLayerInfo = loadedGeoJSONLayers.find(function (info) { return info.name === 'KMC_Buildings'; });
    if (bldgLayerInfo && bldgLayerInfo.sdkFeatures && rec.building_id !== undefined) {
      var match = bldgLayerInfo.sdkFeatures.find(function (f) {
        return f && f.properties && String(f.properties.building_id) === String(rec.building_id);
      });
      if (match && match.geometry) {
        features.push({
          type: 'Feature',
          geometry: match.geometry,
          properties: { custom_label: '' },
        });
      }
    }
    var roadPart = (rec.road && rec.road.road_name_en) || rec.metric_address || '';
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [dispLon, dispLat] },
      properties: {
        custom_label: (rec.house_no || '') + (roadPart ? '\n' + roadPart : ''),
      },
    });
    layerStyleAugments[KMC_HIGHLIGHT_LAYER_NAME] = function (state) {
      state.strokeColor = '#00E5FF';
      state.lineSize = 4;
      state.fillOpacity = 0.25;
      state.fontSize = 12;
      state.labelColor = '#ffffff';
      state.outlineColor = '#000000';
      state.outlineWidthValue = 3;
      state.labelPos = 'cb';
    };
    try {
      await createGeoJSONLayer(
        { type: 'FeatureCollection', features: features },
        KMC_HIGHLIGHT_LAYER_NAME,
        'KMC Highlight',
        'kmc_poi'
      );
    } catch (e) {
      delete layerStyleAugments[KMC_HIGHLIGHT_LAYER_NAME];
      console.warn(scriptName + ': highlight layer error', e);
    }
    showWMSPopupAtPixel({ lon: dispLon, lat: dispLat }, kmcBuildingPopupHtml(rec));
  }

  /** Renders all house numbers from a Plus Code cell onto KMC_House_Numbers. */
  async function kmcShowHouseNumbersForCenter() {
    if (!wmeSDK || !wmeSDK.Map) return;
    var center = await wmeSDK.Map.getMapCenter();
    if (!center || isNaN(Number(center.lat)) || isNaN(Number(center.lon))) {
      setKmcStatus('Could not read map center');
      return;
    }
    var code8 = kmcEncodePlusCode8(center.lat, center.lon);
    setKmcStatus('Looking up house numbers (' + code8 + ')…');
    try {
      var recs = await kmcFetchPlusCodeCell(code8, false);
      kmcLastHnCellsKey = '';
      if (findGeoJsonLayer(KMC_HN_LAYER_NAME)) {
        await removeLmcLayer(KMC_HN_LAYER_NAME);
      }
      var features = recs
        .map(function (r) {
          var lat = Number(r.lat_field);
          var lon = Number(r.long_field);
          if (isNaN(lat) || isNaN(lon)) return null;
          var houseNo = r.house_no !== null && r.house_no !== undefined ? String(r.house_no).trim() : '';
          var roadEn = r.road && r.road.road_name_en ? String(r.road.road_name_en).trim() : '';
          var labelParts = [];
          if (houseNo) labelParts.push(houseNo);
          if (roadEn) labelParts.push(roadEn);
          return {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [lon, lat] },
            properties: {
              id: r.id,
              building_id: r.building_id,
              house_no: r.house_no,
              road_name_en: roadEn,
              custom_label: labelParts.join('\n'),
            },
          };
        })
        .filter(Boolean);
      if (features.length === 0) {
        setKmcStatus('No house numbers found in cell ' + code8);
        return;
      }
      layerStyleAugments[KMC_HN_LAYER_NAME] = function (state) {
        if (featureStyleStore.overrides[KMC_HN_LAYER_NAME]) return;
        state.strokeColor = '#00BFA5';
        state.lineSize = 1;
        state.fillOpacity = 0.2;
      };
      await createGeoJSONLayer(
        { type: 'FeatureCollection', features: features },
        KMC_HN_LAYER_NAME,
        'KMC House Numbers',
        'kmc_house_numbers'
      );
      await wmeSDK.Map.setLayerOpacity({ layerName: KMC_HN_LAYER_NAME, opacity: kmcGroupOpacity });
      setKmcStatus('Loaded ' + features.length + ' house number(s) for cell ' + code8);
    } catch (e) {
      console.error(scriptName + ': KMC Plus Code lookup failed', e);
      setKmcStatus('House number lookup failed (' + code8 + ')');
    }
  }

  /** Called when user clicks a polygon on KMC_Buildings. */
  async function kmcLookupBuildingByFeature(featureId) {
    var info = loadedGeoJSONLayers.find(function (l) { return l.name === 'KMC_Buildings'; });
    if (!info || !info.sdkFeatures) return;
    var feat = info.sdkFeatures.find(function (f) { return f && String(f.id) === String(featureId); });
    if (!feat || !feat.geometry || !feat.geometry.coordinates) return;
    var box = lmcBboxOfCoordinates(feat.geometry.coordinates);
    if (!box) return;
    var dispLon = (box[0] + box[2]) / 2;
    var dispLat = (box[1] + box[3]) / 2;
    var bldgOffset = geoJsonLayerOffsets['KMC_Buildings'];
    var lon = dispLon - (bldgOffset ? bldgOffset.x || 0 : 0);
    var lat = dispLat - (bldgOffset ? bldgOffset.y || 0 : 0);
    var code8 = kmcEncodePlusCode8(lat, lon);
    var bldgId = feat.properties && feat.properties.building_id;
    setKmcStatus('Looking up building ' + (bldgId || '') + ' (' + code8 + ')…');
    try {
      var recs = await kmcFetchPlusCodeCell(code8, false);
      var findMatch = function (list) {
        var found = null;
        if (bldgId !== undefined && bldgId !== null) {
          found = list.find(function (r) { return String(r.building_id) === String(bldgId); }) || null;
        }
        if (!found && list.length > 0) {
          var bestDist = Infinity;
          list.forEach(function (r) {
            var rl = Number(r.lat_field);
            var rn = Number(r.long_field);
            if (isNaN(rl) || isNaN(rn)) return;
            var d = Math.pow(rl - lat, 2) + Math.pow(rn - lon, 2);
            if (d < bestDist) {
              bestDist = d;
              found = r;
            }
          });
          if (bestDist > 0.00032 * 0.00032) found = null;
        }
        return found;
      };
      var match = findMatch(recs);
      // Dense cells (>100 buildings) are truncated at page 1 because KMC returns 401 on page>=2;
      // fall back to a 9-char Plus Code strip (~14m x 275m) which always fits on page 1.
      if (!match && recs.length >= 100) {
        var code9 = kmcEncodePlusCode9(lat, lon);
        var recs9 = await kmcFetchPlusCodeCell(code9, false);
        match = findMatch(recs9);
      }
      if (!match) {
        setKmcStatus('No house number record for this building (' + code8 + ')');
        showWMSPopupAtPixel(
          { lon: dispLon, lat: dispLat },
          '<div style="font-size:12px;">No house number found.<br><b>Building ID:</b> ' +
            kmcEscapeHtml(bldgId || '—') +
            '<br><b>Plus cell:</b> ' +
            kmcEscapeHtml(code8) +
            '</div>'
        );
        return;
      }
      setKmcStatus((match.house_no || 'Found') + ' · Ward ' + (match.ward_no || '?'));
      await kmcHighlightBuildingRecord(match, false);
    } catch (e) {
      console.error(scriptName + ': KMC building click lookup failed', e);
      setKmcStatus('Lookup failed (' + code8 + ')');
    }
  }

  /** Searches KMC buildings by house_no / road name / plus code (auto-strips " - ..." suffix). */
  async function kmcSearchBuildings(rawQuery) {
    var q = String(rawQuery || '').trim();
    if (q.indexOf(' - ') !== -1) q = q.split(' - ')[0].trim();
    if (!q) return [];
    var cacheKey = 'kmc:hn_search:' + q.toLowerCase();
    var cached = await idbCacheGet(KMC_CACHE_STORE, cacheKey, KMC_CACHE_TTL_MS);
    if (cached && Array.isArray(cached.data)) return cached.data;
    var url = KMC_BUILDING_SEARCH_BASE + '?search=' + encodeURIComponent(q) + '&page_size=25';
    var resp = await fetchGeoJson(url, 20000);
    var results = resp && Array.isArray(resp.results) ? resp.results : [];
    if (results.length > 0) {
      await idbCachePut(KMC_CACHE_STORE, { key: cacheKey, ts: Date.now(), data: results }, 0);
    }
    return results;
  }

  /* ------------------------------------------------------------------
     "Nepal GIS Layers" - hierarchy viewport auto-loader
     Ported from the WME GeoFile script (WME-NP-GIS-Layers). Same viewport model as
     the LMC ward loader above (bbox test + padded eviction + grace period +
     debounce), but the areas are DISCOVERED from the published manifests instead of
     a fixed ward list, so the whole country is covered:

       KML_Wards/index.json            province tier (7 entries, each with a bbox)
       KML_Wards/<PROV>/index.json     one entry per local unit: file + bbox
       KML_Wards/<PROV>/<DIST>/<Mun>/<file>.kml

     Both manifest tiers carry the bbox, so no per-ward bbox needs deriving the way
     the LMC endpoints forced - a ward KML is only downloaded once its manifest bbox
     intersects the view. Downloads are parsed once per session and kept in
     npGisFeatureCache / npGisOutlineCache, so a pan back is free.

     The four hierarchy levels come from three sources:
       province          ->  outlines/province.json        (all 7, dissolved)
       district          ->  outlines/<PROV>-<DISTRICT>.json
       municipality      ->  KML_Municipality/<PROV>/<Mun>.kml  (per local unit)
       ward              ->  KML_Wards/<PROV>/.../<unit>.kml    (per local unit)
     Both KML tiers publish a two-stage manifest (index.json -> <PROV>/index.json),
     and every manifest item carries its own bbox, so a file is only ever fetched when
     its OWN bbox is in view. The outlines/ files carry their bbox in-file.

     `KML_Province/<PROV>.kml` exists but is deliberately NOT used: it is a province-wide
     BUNDLE of municipality polygons (schema name "Nepal_Local_Level_Label", 124
     placemarks for Bagmati, 4.8-6.8 MB) and not a province outline at all. The
     dissolved province geometry only exists in outlines/province.json, which covers all
     seven provinces in ~690 KB.

     The country level of the source script is not ported, so `wmeGisLBBOX` is never
     called here - the manifest and outline bboxes are the only viewport test.

     The KMLs are GeoFile exports: GeoKMLer prefixes every <SimpleData> name with
     "ex_", so the ward label lives in NP_GIS_LABEL_FIELD (ex_Address).
     ------------------------------------------------------------------ */
  var NP_GIS_PAGES_ROOT = 'https://kid4rm90s.github.io/WME-Nepal-GIS-Layers/';
  var NP_GIS_WARDS_PATH = 'KML_Wards/';
  var NP_GIS_MUNICIPALITY_PATH = 'KML_Municipality/';
  var NP_GIS_OUTLINES_PATH = 'outlines/';   // dissolved province/district outlines
  var NP_GIS_ROOT_INDEX = 'index.json';
  var NP_GIS_LABEL_FIELD = 'ex_Address';    // GeoKMLer-prefixed ward title
  var NP_GIS_DEBOUNCE_MS = 400;             // debounce applied to wme-map-move-end
  var NP_GIS_FETCH_CONCURRENCY = 4;         // parallel downloads per batch
  // Higher than the LMC loader's 60 on purpose: the municipality level is one layer per
  // local unit (730 nationally), so a dense view can hold many small layers at once.
  var NP_GIS_MAX_LAYERS = 120;              // hard cap on the number of viewport layers
  var NP_GIS_EVICT_PADDING = 0.5;           // keep a layer until it is 50% of a viewport clear
  var NP_GIS_EVICT_GRACE_MS = 8000;         // ...and only once it has been out of range this long
  var NP_GIS_KML_TIMEOUT_MS = 60000;        // one KML can be ~0.5 MB, so allow longer than JSON
  var NP_GIS_OUTLINE_TIMEOUT_MS = 60000;    // province.json is ~0.7 MB on its own
  var NP_GIS_AUTO_STORAGE_KEY = '_wme_nepali_wms_np_gis';

  // Draw order, bottom -> top: parent fills must render underneath the ward outlines.
  // Only the ticked levels are ever requested.
  var NP_GIS_LEVELS = ['province', 'district', 'municipality', 'ward'];
  var NP_GIS_LEVEL_LABEL = {
    province: 'Province',
    district: 'District',
    municipality: 'Municipality',
    ward: 'Ward',
  };
  // One layer-name / id prefix per level, e.g. NP_P_BA / NP_D_BA_BHAKTAPUR /
  // NP_M_BA_BHAKTAPUR / NP_W_BA_BHAKTAPUR_Bhaktapur.
  var NP_GIS_LEVEL_PREFIX = {
    province: 'NP_P_',
    district: 'NP_D_',
    municipality: 'NP_M_',
    ward: 'NP_W_',
  };
  // Only a stroke colour and a relative line weight stay per level, so the hierarchy stays
  // readable when several levels are drawn at once. Every other style value - font size,
  // line opacity/style, fill opacity, label colour, outline and position - still comes from
  // the Style Settings card, applied through layerStyleAugments so a style change cannot
  // drop the level's colour or weight.
  // The DEFAULTS here are the fallback; the live colour of a level is npGisLevelColors[level]
  // (initialised from these, then overridden by the user's picker - see loadNpGisState).
  // The four defaults are kept far apart from EACH OTHER (a violet district sat too close to
  // the ward's magenta) and off the WME road palette, where cyan and orange both read as a road.
  var NP_GIS_LEVEL_STYLE = {
    province: { color: '#E53935', weight: 3 },      // red
    district: { color: '#ffa600', weight: 2.5 },    // amber
    municipality: { color: '#D81B60', weight: 2 },  // deep pink (was cyan - same as WME roads)
    ward: { color: '#e100ff', weight: 1.5 },        // magenta
  };

  // Per-level stroke colour OVERRIDE. A level with an entry here ignores the Style Settings
  // stroke colour and is drawn in this one; a level whose entry is the empty string has no
  // override and is drawn in whatever the Style Settings tab gives it - global, or that
  // layer's own override - exactly like any other feature layer.
  // Seeded from NP_GIS_LEVEL_STYLE so the hierarchy is distinct out of the box, and cleared
  // again by each level's "reset" control on the card (see resetNpGisLevelColor).
  var npGisLevelColors = {};
  NP_GIS_LEVELS.forEach(function (level) {
    npGisLevelColors[level] = (NP_GIS_LEVEL_STYLE[level] || {}).color || '';
  });

  /** The stroke colour the Style Settings tab currently applies to a layer without an
   *  override - the value a level falls back to, and the one its picker shows after a reset. */
  function npGisStyleSettingsColor(layerName) {
    try {
      return resolveStyleValues(rawStyleValues(layerName)).strokeColor;
    } catch (e) {
      return FEATURE_STYLE_DEFAULTS.strokeColor;
    }
  }

  // Refreshers of the Nepal GIS card's per-level colour swatches, one per level, built with
  // the card. They re-point each picker/dot at the colour the level is actually drawn in, so
  // a change made on the Settings tab's Style Settings is reflected when the user comes back
  // to the Layers tab - the card itself is built once and never rebuilt.
  var npGisColorSwatchRefreshers = [];
  // The outline levels are drawn from dissolved polygons that carry no display name of
  // their own, so they were originally routed through the unlabelled 'boundary' type.
  // They now get a per-level DEFAULT LABEL instead (see NP_GIS_LEVEL_DEFAULT_LABEL), and
  // because a set labelField short-circuits the labelled/unlabelled trait in
  // npwResolveLabelText, the 'boundary' type still renders those labels correctly.
  var NP_GIS_OUTLINE_LAYER_TYPE = 'boundary';

  // Minimum zoom at which each level is loaded. Everything is load-on-demand, so a level
  // that is below its gate is simply not fetched - and its already-loaded layers are
  // dropped again, because a gate that left its layers behind would not gate anything
  // (see pruneNpGisLayersAboveZoom).
  var NP_GIS_LEVEL_MIN_ZOOM = {
    province: 8,
    district: 10,
    municipality: 11,
    ward: 14,
  };

  // The label each level uses while the user has not picked a label field of their own
  // (see npGisLevelAugment). These are the same ${attr} templates the Style Settings
  // label-field box accepts, so they can be copied there to be edited.
  // The ward level is absent on purpose: it keeps its built-in ex_Address label.
  // NOTE: `ex\u0938\u094d\u0925` is a Devanagari SimpleField name in the KML_Municipality
  // export, and the `\n` is the formatter's line-break escape (a real newline here would
  // simply end the string literal).
  var NP_GIS_LEVEL_DEFAULT_LABEL = {
    province: 'name',
    district: 'district',
    municipality: '${ex_Changed_Na}\\n${ex_\u0938\u094d\u0925}',
  };

  var npGisEnabled = false;                 // master switch of the group
  var npGisAutoRemoveEnabled = true;        // drop layers that leave the padded viewport
  // Ward only by default: it is the level the loader was ported for, and the three outline
  // levels are wide fills that would hide the map if they came on unasked.
  var npGisLevelsEnabled = { province: false, district: false, municipality: false, ward: true };
  var npGisDebounceTimer = null;
  var npGisEvictTimer = null;
  var npGisUpdateInFlight = false;
  var npGisUpdatePending = false;
  var npGisRootIndexCache = null;           // KML_Wards/index.json
  var npGisProvinceIndexCache = new Map();  // provKey -> the KML_Wards province manifest
  var npGisMunicipalityIndexCache = new Map(); // provKey -> the KML_Municipality manifest
  var npGisFeatureCache = new Map();        // base path + file -> Promise<{ geojson, features }>
  var npGisOutlineCache = new Map();        // outlines/... path -> Promise<features>
  var npGisActiveLayers = new Map();        // layer name -> { level, file, bbox, lastSeen }
  var npGisPropertyLogged = false;          // one-off diagnostic of a parsed KML's property keys

  /** True while at least one hierarchy level is ticked. */
  function npGisAnyLevelEnabled() {
    return NP_GIS_LEVELS.some(function (level) {
      return !!npGisLevelsEnabled[level];
    });
  }

  /** True when `zoom` is close enough in for the level to be loaded. */
  function npGisLevelAllowedAtZoom(level, zoom) {
    var min = NP_GIS_LEVEL_MIN_ZOOM[level];
    return min === undefined || zoom >= min;
  }

  /** The ticked levels that are also allowed at `zoom`, in draw order. */
  function npGisLevelsAtZoom(zoom) {
    return NP_GIS_LEVELS.filter(function (level) {
      return !!npGisLevelsEnabled[level] && npGisLevelAllowedAtZoom(level, zoom);
    });
  }

  /** Layer name for a level + key, sanitised the way the SDK layer ids expect. */
  function npGisLevelLayerName(level, key) {
    var prefix = NP_GIS_LEVEL_PREFIX[level] || 'NP_X_';
    return prefix + String(key).replace(/[^a-z0-9_-]/gi, '_');
  }

  /** Builds a GitHub Pages URL from a repo-relative path (Pages paths are case-sensitive). */
  function npGisUrl(relPath) {
    return NP_GIS_PAGES_ROOT + relPath.split('/').map(encodeURIComponent).join('/');
  }

  // GETs a text resource through GM_xmlhttpRequest (no CORS limits). `headers` is
  // optional and used by the postal-code loader, which talks to Google Sheets.
  function npGisFetchText(url, timeoutMs, headers) {
    return new Promise(function (resolve, reject) {
      GM_xmlhttpRequest({
        method: 'GET',
        url: url,
        headers: headers || {},
        timeout: timeoutMs || 30000,
        onload: function (response) {
          if (response.status < 200 || response.status >= 300) {
            reject(new Error('HTTP ' + response.status + ' for ' + url));
            return;
          }
          resolve(response.responseText);
        },
        onerror: function () {
          reject(new Error('network error for ' + url));
        },
        ontimeout: function () {
          reject(new Error('request timeout for ' + url));
        },
      });
    });
  }

  function getNpGisRootIndex() {
    if (!npGisRootIndexCache) {
      npGisRootIndexCache = npGisFetchText(npGisUrl(NP_GIS_WARDS_PATH + NP_GIS_ROOT_INDEX))
        .then(function (text) {
          return JSON.parse(text);
        })
        .catch(function (e) {
          npGisRootIndexCache = null; // allow a retry on a later pass
          throw e;
        });
    }
    return npGisRootIndexCache;
  }

  function getNpGisProvinceIndex(provKey, relPath) {
    if (!npGisProvinceIndexCache.has(provKey)) {
      npGisProvinceIndexCache.set(
        provKey,
        npGisFetchText(npGisUrl(NP_GIS_WARDS_PATH + relPath))
          .then(function (text) {
            return JSON.parse(text);
          })
          .catch(function (e) {
            npGisProvinceIndexCache.delete(provKey); // allow a retry on a later pass
            throw e;
          })
      );
    }
    return npGisProvinceIndexCache.get(provKey);
  }

  /** The KML_Municipality manifest of one province (one entry per local unit). */
  function getNpGisMunicipalityIndex(provKey) {
    if (!npGisMunicipalityIndexCache.has(provKey)) {
      npGisMunicipalityIndexCache.set(
        provKey,
        npGisFetchText(npGisUrl(NP_GIS_MUNICIPALITY_PATH + provKey + '/' + NP_GIS_ROOT_INDEX))
          .then(function (text) {
            return JSON.parse(text);
          })
          .catch(function (e) {
            npGisMunicipalityIndexCache.delete(provKey); // allow a retry on a later pass
            throw e;
          })
      );
    }
    return npGisMunicipalityIndexCache.get(provKey);
  }

  /** Layer name / key for one ward manifest item: NP_W_BA_BHAKTAPUR_Bhaktapur. */
  function npGisLayerNameFor(item) {
    var base = String(item.file || '').split('/').pop().replace(/\.kml$/i, '');
    return npGisLevelLayerName('ward', base);
  }

  // Per-level structural style, registered through layerStyleAugments so it survives a
  // Style Settings change. `state.lineSize` is MULTIPLIED by the level's relative weight
  // rather than overwritten, so the hierarchy keeps its proportions when the Line Size
  // slider moves - which is exactly why this has to re-run after every style resolve.
  function npGisLevelAugment(level) {
    var levelStyle = NP_GIS_LEVEL_STYLE[level] || {};
    var defaultLabel = NP_GIS_LEVEL_DEFAULT_LABEL[level] || '';
    return function (state) {
      // An override wins; with no override the base colour is left exactly as the Style
      // Settings tab resolved it, so that tab's Stroke Color works on these levels too. The
      // augment re-runs on every style resolve (see applyStyleToLoadedLayers), so either
      // source needs no layer rebuild.
      var color = npGisLevelColors[level];
      if (color) state.strokeColor = color;
      state.lineSize = (Number(state.lineSize) || 0) * (levelStyle.weight || 1);
      // The sentinels mean "follow the stroke colour", and resolveStyleValues already
      // resolved them against the BASE colour - so that has to be redone here.
      if (state.labelColorSync) state.labelColor = state.strokeColor;
      if (state.outlineColorSync) state.outlineColor = state.strokeColor;
      // The level's default label applies only while nothing has been chosen for it: an
      // empty labelField means "the layer type's built-in label", and for these levels the
      // built-in label IS the level default. LABEL_FIELD_NONE and any user template are
      // non-empty, so either one wins and survives the next style resolve.
      if (!state.labelField && defaultLabel) state.labelField = defaultLabel;
    };
  }

  // Flattens Multi* GeoJSON geometries (e.g. dissolved outlines/*.json) into single
  // geometries and gives every feature its own cloned properties object:
  // createGeoJSONLayer writes `__bbox` and `custom_label` per feature, so a shared
  // properties object would make the last part's bbox win for all of them.
  // GeoKMLer v3 already flattens MultiGeometry, clones properties, and drops elevation.
  function npGisFlattenCollection(collection) {
    var features = [];
    var source = (collection && collection.features) || [];

    var cloneProperties = function (properties) {
      var copy = {};
      Object.keys(properties || {}).forEach(function (key) {
        copy[key] = properties[key];
      });
      return copy;
    };

    var push = function (geometry, properties) {
      features.push({ type: 'Feature', geometry: geometry, properties: cloneProperties(properties) });
    };

    source.forEach(function (feature) {
      if (!feature || !feature.geometry) return;
      var geometry = feature.geometry;
      var properties = feature.properties || {};
      var parts = geometry.coordinates;

      if (geometry.type === 'MultiPolygon' && Array.isArray(parts)) {
        parts.forEach(function (polygon) {
          push({ type: 'Polygon', coordinates: polygon }, properties);
        });
      } else if (geometry.type === 'MultiLineString' && Array.isArray(parts)) {
        parts.forEach(function (line) {
          push({ type: 'LineString', coordinates: line }, properties);
        });
      } else if (geometry.type === 'MultiPoint' && Array.isArray(parts)) {
        parts.forEach(function (point) {
          push({ type: 'Point', coordinates: point }, properties);
        });
      } else {
        push(geometry, properties);
      }
    });

    return { type: 'FeatureCollection', features: features };
  }

  // Downloads + parses one KML, caching the parsed GeoJSON features in IndexedDB 3
  // (NepaliWMSGisCache / 'gis', durability: 'relaxed') so revisits survive reloads, RAM is
  // not filled with every visited ward, and every read returns a fresh structured-cloned
  // copy (safe against in-place coordinate shifts). Concurrent requests for the same key
  // share one in-flight Promise in npGisFeatureCache and release it on settle.
  function getNpGisKmlFeatures(basePath, item) {
    var cacheKey = basePath + item.file;
    var dbKey = 'kml:' + cacheKey;
    if (!npGisFeatureCache.has(cacheKey)) {
      var pending = idbCacheGet(GIS_CACHE_STORE, dbKey, GIS_CACHE_TTL_MS)
        .then(function (cached) {
          if (cached && Array.isArray(cached.features)) {
            return {
              geojson: { type: 'FeatureCollection', features: cached.features },
              features: cached.features,
            };
          }
          return npGisFetchText(npGisUrl(cacheKey), NP_GIS_KML_TIMEOUT_MS).then(function (text) {
            if (typeof GeoKMLer !== 'function') {
              throw new Error('GeoKMLer is unavailable - check the @require entry');
            }
            var reader = new GeoKMLer();
            // GeoKMLer v3.0.0: toGeoJSON(doc, includeCrs, dropElevation, style, castTypes, rfc7946Winding)
            // Keep style=false and castTypes=false so KML inline styles do not pollute feature
            // properties and existing string ex_* fields keep exact compatibility.
            var collection = npGisFlattenCollection(
              reader.toGeoJSON(reader.read(text), false, true, false, false, true)
            );
            if (collection.features.length > 0 && !npGisPropertyLogged) {
              npGisPropertyLogged = true;
              console.log(
                scriptName + ': Nepal GIS KML property keys (' + cacheKey + ') ->',
                Object.keys(collection.features[0].properties)
              );
            }
            // Persist parsed features in IndexedDB 3 (best-effort, non-blocking).
            idbCachePut(GIS_CACHE_STORE, { key: dbKey, ts: Date.now(), features: collection.features }, GIS_CACHE_MAX_ENTRIES);
            return { geojson: collection, features: collection.features };
          });
        })
        .finally(function () {
          npGisFeatureCache.delete(cacheKey);
        });
      npGisFeatureCache.set(cacheKey, pending);
    }
    return npGisFeatureCache.get(cacheKey);
  }

  // Downloads + caches one dissolved-outline FeatureCollection in IndexedDB 3 ('gis' store).
  // Concurrent requests for the same outline file share one in-flight Promise.
  function getNpGisOutlineFeatures(relPath) {
    var dbKey = 'outline:' + relPath;
    if (!npGisOutlineCache.has(relPath)) {
      var pending = idbCacheGet(GIS_CACHE_STORE, dbKey, GIS_CACHE_TTL_MS)
        .then(function (cached) {
          if (cached && Array.isArray(cached.features) && cached.features.length > 0) {
            return cached.features;
          }
          return npGisFetchText(npGisUrl(NP_GIS_OUTLINES_PATH + relPath), NP_GIS_OUTLINE_TIMEOUT_MS).then(function (text) {
            var collection = npGisFlattenCollection(JSON.parse(text));
            if (collection.features.length === 0) {
              throw new Error('no features in ' + relPath);
            }
            idbCachePut(GIS_CACHE_STORE, { key: dbKey, ts: Date.now(), features: collection.features }, GIS_CACHE_MAX_ENTRIES);
            return collection.features;
          });
        })
        .finally(function () {
          npGisOutlineCache.delete(relPath);
        });
      npGisOutlineCache.set(relPath, pending);
    }
    return npGisOutlineCache.get(relPath);
  }

  // Creates one outline layer for a level, from the features a single outline file holds
  // for that level.
  // DELIBERATE DEVIATION from WME GeoFile: that script keys its district layer by PROVINCE
  // and appends every visible district to it, which forces a parts-Set per layer and an
  // append path that has to keep its own feature store in sync. Here each outline file
  // becomes its own layer per level (NP_D_BA_BHAKTAPUR), so a layer is always created whole
  // and never appended to - eviction then works per district instead of per province, and
  // nothing has to be pushed into loadedGeoJSONLayers after creation.
  async function addNpGisOutlineLayer(level, layerKey, relPath, bbox, select, displayKey) {
    if (!npGisLevelsEnabled[level]) return 0;

    var layerName = npGisLevelLayerName(level, layerKey);
    if (npGisActiveLayers.has(layerName) || findGeoJsonLayer(layerName)) return 0;

    var features = (await getNpGisOutlineFeatures(relPath)).filter(select);
    if (features.length === 0) return 0;

    npGisActiveLayers.set(layerName, { level: level, file: relPath, bbox: bbox, lastSeen: Date.now() });
    layerStyleAugments[layerName] = npGisLevelAugment(level);
    try {
      await createGeoJSONLayer(
        { type: 'FeatureCollection', features: features },
        layerName,
        displayKey,
        NP_GIS_OUTLINE_LAYER_TYPE
      );
    } catch (e) {
      npGisActiveLayers.delete(layerName); // allow a retry on a later pass
      delete layerStyleAugments[layerName];
      throw e;
    }
    return 1;
  }

  /** Fetches one in-view ward KML and puts it on its own layer. */
  async function addNpGisWardLayer(item) {
    var layerName = npGisLayerNameFor(item);
    // Already tracked, or loaded by hand earlier - nothing to do either way.
    if (npGisActiveLayers.has(layerName) || findGeoJsonLayer(layerName)) return 0;

    var loaded = await getNpGisKmlFeatures(NP_GIS_WARDS_PATH, item);
    if (!loaded.features.length) {
      console.warn(scriptName + ': ' + item.file + ' produced no features - skipped.');
      return 0;
    }

    npGisActiveLayers.set(layerName, { level: 'ward', file: item.file, bbox: item.bbox, lastSeen: Date.now() });
    layerStyleAugments[layerName] = npGisLevelAugment('ward');
    try {
      // 'ward' type: labelled from custom_label, which createGeoJSONLayer fills from
      // the KML's ex_Address. `wardNo` only feeds the log line; the shift pairing in
      // shiftGeoJsonLayer looks for LMC_Ward_* partners and simply finds none.
      await createGeoJSONLayer(loaded.geojson, layerName, item.municipality || item.district, 'ward');
    } catch (e) {
      npGisActiveLayers.delete(layerName); // allow a retry on a later pass
      delete layerStyleAugments[layerName];
      throw e;
    }
    return 1;
  }

  // Fetches one in-view municipality KML and puts it on its own layer. The file path is
  // `<PROV>/<Municipality>.kml`, so both the province key and the layer name come from it.
  // Unlabelled on purpose: this tree is a raw ArcGIS export whose attribute names are
  // unusable (`District_2`, `GAPA_NAP_2`, `GN_TYPE_13`, plus one mojibake Devanagari
  // field name), so only the geometry and the manifest bbox are taken from it.
  async function addNpGisMunicipalityLayer(item) {
    if (!npGisLevelsEnabled.municipality) return 0;

    var relPath = String(item.file || '');
    var provKey = relPath.split('/')[0];
    var base = relPath.split('/').pop().replace(/\.kml$/i, '');
    var layerName = npGisLevelLayerName('municipality', provKey + '_' + base);
    if (npGisActiveLayers.has(layerName) || findGeoJsonLayer(layerName)) return 0;

    var loaded = await getNpGisKmlFeatures(NP_GIS_MUNICIPALITY_PATH, item);
    if (!loaded.features.length) {
      console.warn(scriptName + ': ' + item.file + ' produced no features - skipped.');
      return 0;
    }

    npGisActiveLayers.set(layerName, {
      level: 'municipality',
      file: item.file,
      bbox: item.bbox,
      lastSeen: Date.now(),
    });
    layerStyleAugments[layerName] = npGisLevelAugment('municipality');
    try {
      await createGeoJSONLayer(
        loaded.geojson,
        layerName,
        item.municipality || base,
        NP_GIS_OUTLINE_LAYER_TYPE
      );
    } catch (e) {
      npGisActiveLayers.delete(layerName); // allow a retry on a later pass
      delete layerStyleAugments[layerName];
      throw e;
    }
    return 1;
  }

  /** Downloads manifest items in batches, tolerating a per-item failure. */
  async function loadNpGisBatch(items, loader) {
    var added = 0;
    for (var offset = 0; offset < items.length; offset += NP_GIS_FETCH_CONCURRENCY) {
      var batch = items.slice(offset, offset + NP_GIS_FETCH_CONCURRENCY);
      var results = await Promise.all(
        batch.map(function (item) {
          return loader(item).catch(function (e) {
            console.warn(scriptName + ': could not load ' + item.file, e);
            return 0;
          });
        })
      );
      added += results.reduce(function (total, value) {
        return total + value;
      }, 0);
    }
    return added;
  }

  // Removes one Nepal GIS layer. removeLmcLayer() is the shared single-layer teardown
  // (SDK layer + loadedGeoJSONLayers entry + style state + window + offset + dropdown
  // refresh), so it is reused here rather than duplicated.
  async function removeNpGisLayer(layerName) {
    npGisActiveLayers.delete(layerName);
    await removeLmcLayer(layerName);
  }

  // Drops auto-loaded ward layers that have left the viewport. Same two guards as the
  // LMC loader: a padded viewport (hysteresis) and a grace period, which also keeps a
  // pan back instant. NP_GIS_MAX_LAYERS stays as a hard cap.
  async function pruneNpGisLayers(viewport) {
    if (!Array.isArray(viewport)) return 0;
    var keep = lmcPadBbox(viewport, NP_GIS_EVICT_PADDING);
    var now = Date.now();
    var removed = 0;

    if (npGisAutoRemoveEnabled) {
      var waiting = [];
      var entries = Array.from(npGisActiveLayers.entries());
      for (var i = 0; i < entries.length; i++) {
        var layerName = entries[i][0];
        var record = entries[i][1];
        if (!Array.isArray(record.bbox)) continue; // no bbox to test - never evicted by position
        if (lmcBboxesIntersect(keep, record.bbox)) {
          record.lastSeen = now;
          continue;
        }
        var idle = now - record.lastSeen;
        if (idle >= NP_GIS_EVICT_GRACE_MS) {
          await removeNpGisLayer(layerName);
          removed++;
        } else {
          waiting.push(NP_GIS_EVICT_GRACE_MS - idle);
        }
      }
      // Nothing else would trigger another pass if the user stops panning now.
      if (waiting.length > 0) scheduleNpGisEvictionCheck(Math.min.apply(null, waiting) + 250);
    }

    // Hard cap safety net (always active, even with auto-remove switched off).
    var excess = npGisActiveLayers.size - NP_GIS_MAX_LAYERS;
    if (excess > 0) {
      var oldestFirst = Array.from(npGisActiveLayers.entries()).sort(function (a, b) {
        return a[1].lastSeen - b[1].lastSeen;
      });
      for (var j = 0; j < oldestFirst.length; j++) {
        if (excess <= 0) break;
        await removeNpGisLayer(oldestFirst[j][0]);
        removed++;
        excess--;
      }
    }

    return removed;
  }

  // Drops the layers of levels that `zoom` is too far out for.
  // Unlike the position-based eviction above this is IMMEDIATE, with no padding or grace
  // period: a zoom gate that left its layers behind would not gate anything, and a
  // province-wide view would otherwise keep every ward polygon it had ever loaded.
  // Nothing is lost by it - the parsed KMLs stay in npGisFeatureCache, so zooming back in
  // re-creates the layers without touching the network.
  async function pruneNpGisLayersAboveZoom(zoom) {
    var names = [];
    npGisActiveLayers.forEach(function (record, layerName) {
      // A level the user has switched off is left to setNpGisLevelEnabled().
      if (!npGisLevelsEnabled[record.level]) return;
      if (npGisLevelAllowedAtZoom(record.level, zoom)) return;
      names.push(layerName);
    });
    for (var i = 0; i < names.length; i++) {
      await removeNpGisLayer(names[i]);
    }
    return names.length;
  }

  // Master routine. Levels are gated by zoom first (see NP_GIS_LEVEL_MIN_ZOOM), then
  // intersection testing happens in stages so only the files that can actually be visible
  // are ever downloaded:
  //   1. the root manifest's province bboxes;
  //   2. per province, the ward manifest's per-local-unit bboxes (which also give the
  //      districts in view) and the municipality manifest's own per-local-unit bboxes.
  // The province level reads the shared outlines/province.json and the district level
  // outlines/<PROV>-<DISTRICT>.json; municipalities and wards each read their own
  // per-local-unit KML tree, so every layer owns the bbox it was fetched for. Lighter
  // files load first and the ward KMLs (up to ~0.5 MB each) last. Every pass ends by
  // pruning the layers that have drifted out of the viewport.
  async function updateNpGisViewportLayers() {
    if (!npGisEnabled) return;
    if (npGisUpdateInFlight) {
      npGisUpdatePending = true;
      return;
    }
    npGisUpdateInFlight = true;
    npGisUpdatePending = false;

    var viewport = await lmcViewportBbox();
    try {
      if (!viewport) {
        setNpGisStatus('Waiting for the map…');
        return;
      }

      if (!npGisAnyLevelEnabled()) {
        setNpGisStatus('No level ticked');
        await pruneNpGisLayers(viewport);
        return;
      }

      var zoom = 0;
      try {
        zoom = await wmeSDK.Map.getZoomLevel();
      } catch (e) {
        // Assume the most permissive gate rather than blocking every level.
        zoom = NP_GIS_LEVEL_MIN_ZOOM.ward;
      }

      // Levels below their zoom gate are dropped first, so the pass below only ever sees
      // what the current zoom is actually allowed to show.
      var zoomRemoved = await pruneNpGisLayersAboveZoom(zoom);
      var levelsAllowed = npGisLevelsAtZoom(zoom);

      if (levelsAllowed.length === 0) {
        await pruneNpGisLayers(viewport);
        setNpGisStatus(
          'Zoom ' +
            zoom +
            ' — ' +
            NP_GIS_LEVELS.filter(function (level) {
              return !!npGisLevelsEnabled[level];
            })
              .map(function (level) {
                return NP_GIS_LEVEL_LABEL[level] + ' needs zoom ' + NP_GIS_LEVEL_MIN_ZOOM[level] + '+';
              })
              .join(', ')
        );
        return;
      }

      var isLevelAllowed = function (level) {
        return levelsAllowed.indexOf(level) !== -1;
      };

      var rootIndex = await getNpGisRootIndex();
      var provinces = [];
      var provinceMap = (rootIndex && rootIndex.provinces) || {};
      Object.keys(provinceMap).forEach(function (provKey) {
        var info = provinceMap[provKey] || {};
        if (Array.isArray(info.bbox) && lmcBboxesIntersect(viewport, info.bbox)) {
          provinces.push({ key: provKey, info: info });
        }
      });

      if (provinces.length === 0) {
        var noneInView = await pruneNpGisLayers(viewport);
        setNpGisStatus(
          'No Nepal province in view' + (noneInView > 0 ? ' — removed ' + noneInView + ' layer(s)' : '')
        );
        return;
      }

      setNpGisStatus(
        'Scanning ' +
          provinces
            .map(function (province) {
              return province.info.name || province.key;
            })
            .join(', ') +
          '…'
      );

      var wantedWards = [];
      var wantedMunicipalities = [];
      var added = 0;
      var outlineErrors = 0;
      var noteOutlineError = function (e) {
        outlineErrors++;
        console.warn(scriptName + ': could not load an outline layer', e);
        return 0;
      };

      for (var p = 0; p < provinces.length; p++) {
        var provKey = provinces[p].key;
        var info = provinces[p].info;
        var provinceIndex = null;
        try {
          provinceIndex = await getNpGisProvinceIndex(provKey, info.index || provKey + '/index.json');
        } catch (e) {
          console.warn(scriptName + ': could not load the ' + provKey + ' ward manifest', e);
          continue;
        }

        // Province outline: a single feature selected out of the shared province.json.
        if (isLevelAllowed('province')) {
          added += await addNpGisOutlineLayer(
            'province',
            provKey,
            'province.json',
            Array.isArray(info.bbox) ? info.bbox : null,
            function (feature) {
              return feature.properties && feature.properties.province === provKey;
            },
            info.name || provKey
          ).catch(noteOutlineError);
        }

        // A district's bbox is the union of the local units the manifest lists for it,
        // which is also the test for whether its outline file is worth downloading.
        var items = (provinceIndex && provinceIndex.items) || [];
        var districts = new Map();
        for (var i = 0; i < items.length; i++) {
          var item = items[i];
          if (!Array.isArray(item.bbox) || !lmcBboxesIntersect(viewport, item.bbox)) continue;
          var known = districts.get(item.district);
          districts.set(item.district, {
            bbox: known ? lmcUnionBbox(known.bbox, item.bbox) : item.bbox,
          });
          wantedWards.push(item);
        }

        if (isLevelAllowed('district')) {
          var districtKeys = Array.from(districts.keys());
          for (var d = 0; d < districtKeys.length; d++) {
            var districtKey = districtKeys[d];
            added += await addNpGisOutlineLayer(
              'district',
              provKey + '_' + districtKey,
              provKey + '-' + districtKey + '.json',
              districts.get(districtKey).bbox,
              function (feature) {
                return feature.properties && feature.properties.level === 'district';
              },
              districtKey
            ).catch(noteOutlineError);
          }
        }

        // Municipalities read their own per-local-unit manifest, so each layer gets its own
        // bbox and a whole district file is never fetched just to reach one local unit.
        if (isLevelAllowed('municipality')) {
          try {
            var munIndex = await getNpGisMunicipalityIndex(provKey);
            var munItems = (munIndex && munIndex.items) || [];
            for (var m = 0; m < munItems.length; m++) {
              if (Array.isArray(munItems[m].bbox) && lmcBboxesIntersect(viewport, munItems[m].bbox)) {
                wantedMunicipalities.push(munItems[m]);
              }
            }
          } catch (e) {
            console.warn(scriptName + ': could not load the ' + provKey + ' municipality manifest', e);
          }
        }
      }

      // Then the downloads, lightest first: a municipality KML is ~13 KB, a ward KML up to
      // ~0.5 MB.
      if (isLevelAllowed('municipality')) {
        added += await loadNpGisBatch(wantedMunicipalities, addNpGisMunicipalityLayer);
      }
      if (isLevelAllowed('ward')) {
        added += await loadNpGisBatch(wantedWards, addNpGisWardLayer);
      }

      var removed = await pruneNpGisLayers(viewport);
      var levelsOn = levelsAllowed.join(' + ') || 'none';
      var summary =
        (added > 0 ? 'Added ' + added + ' layer(s)' : 'Up to date') +
        ' — ' +
        npGisActiveLayers.size +
        ' loaded [zoom ' +
        zoom +
        ': ' +
        levelsOn +
        ']';
      if (removed > 0) summary += ', removed ' + removed;
      if (zoomRemoved > 0) summary += ', ' + zoomRemoved + ' below zoom gate';
      if (outlineErrors > 0) summary += ' — ' + outlineErrors + ' outline file(s) unavailable';
      setNpGisStatus(summary);
    } catch (e) {
      console.error(scriptName + ': Nepal GIS viewport update failed', e);
      setNpGisStatus('Error: ' + e.message);
    } finally {
      npGisUpdateInFlight = false;
      if (npGisUpdatePending && npGisEnabled) {
        npGisUpdatePending = false;
        scheduleNpGisViewportUpdate();
      }
    }
  }

  /** Updates the sidebar status line for the Nepal GIS loader. */
  function setNpGisStatus(text) {
    var element = document.getElementById('npGisStatus');
    if (element) element.textContent = text;
  }

  /** Debounces viewport updates so rapid panning does not trigger repeated fetches. */
  function scheduleNpGisViewportUpdate() {
    if (!npGisEnabled) return;
    clearTimeout(npGisDebounceTimer);
    npGisDebounceTimer = setTimeout(function () {
      updateNpGisViewportLayers();
    }, NP_GIS_DEBOUNCE_MS);
  }

  /** Queues one follow-up pass so a layer inside its grace period still gets removed. */
  function scheduleNpGisEvictionCheck(delayMs) {
    if (npGisEvictTimer) return; // a pass is already queued
    npGisEvictTimer = setTimeout(function () {
      npGisEvictTimer = null;
      if (npGisEnabled) updateNpGisViewportLayers();
    }, Math.max(delayMs, 250));
  }

  // --- Group state (localStorage) ---
  function loadNpGisState() {
    var saved = npwLoadJson(NP_GIS_AUTO_STORAGE_KEY, {});
    npGisEnabled = !!saved.enabled;
    npGisAutoRemoveEnabled = saved.autoRemove !== false;
    if (saved.levels && typeof saved.levels === 'object') {
      NP_GIS_LEVELS.forEach(function (level) {
        if (typeof saved.levels[level] === 'boolean') npGisLevelsEnabled[level] = saved.levels[level];
      });
    }
    // Per-level stroke colours. Only a value that looks like a colour is accepted, so a
    // corrupt or hand-edited store cannot paint a layer invisible or crash the renderer.
    if (saved.colors && typeof saved.colors === 'object') {
      NP_GIS_LEVELS.forEach(function (level) {
        var value = saved.colors[level];
        if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) npGisLevelColors[level] = value;
      });
    }
  }

  function saveNpGisState() {
    npwSaveJson(NP_GIS_AUTO_STORAGE_KEY, {
      enabled: npGisEnabled,
      autoRemove: npGisAutoRemoveEnabled,
      levels: npGisLevelsEnabled,
      colors: npGisLevelColors,
    });
  }

  // Sets one level's stroke colour OVERRIDE, persists it and restyles the layers already on
  // the map (the augment reads the override, so a redraw is all that is needed - no reload).
  function setNpGisLevelColor(level, color) {
    if (NP_GIS_LEVELS.indexOf(level) === -1) return;
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return;
    npGisLevelColors[level] = color;
    saveNpGisState();
    scheduleStyleApply();
  }

  // Drops one level's override so it follows the Style Settings tab again, and restyles.
  function resetNpGisLevelColor(level) {
    if (NP_GIS_LEVELS.indexOf(level) === -1) return;
    npGisLevelColors[level] = '';
    saveNpGisState();
    scheduleStyleApply();
  }

  /** Re-points every level's colour swatch at the colour it is actually drawn in. */
  function refreshNpGisLevelSwatches() {
    npGisColorSwatchRefreshers.forEach(function (refresh) {
      try {
        refresh();
      } catch (e) {
        // A refresh must never break the tab switch; the swatch simply keeps its old value.
      }
    });
  }

  function setNpGisEnabled(enabled) {
    npGisEnabled = !!enabled;
    saveNpGisState();
    if (npGisEnabled) {
      setNpGisStatus('Scanning viewport…');
      scheduleNpGisViewportUpdate();
    } else {
      setNpGisStatus('Disabled');
    }
  }

  function setNpGisAutoRemoveEnabled(enabled) {
    npGisAutoRemoveEnabled = !!enabled;
    saveNpGisState();
    if (npGisEnabled) scheduleNpGisViewportUpdate();
  }

  /** Ticking a level queues it for loading; unticking removes its layers immediately. */
  async function setNpGisLevelEnabled(level, enabled) {
    npGisLevelsEnabled[level] = !!enabled;
    saveNpGisState();

    if (!enabled) {
      var names = Array.from(npGisActiveLayers.entries())
        .filter(function (entry) {
          return entry[1].level === level;
        })
        .map(function (entry) {
          return entry[0];
        });
      for (var i = 0; i < names.length; i++) {
        await removeNpGisLayer(names[i]);
      }
    }

    if (npGisEnabled) scheduleNpGisViewportUpdate();
    else if (!enabled) setNpGisStatus(NP_GIS_LEVEL_LABEL[level] + ' layers removed');
  }

  // Removes every Nepal GIS layer of this group (its own "Clear" button), deliberately
  // leaving Lalitpur HN (LMC_Ward_*) and any other unrelated feature layers alone.
  async function clearNpGisLayers() {
    var prefixes = Object.keys(NP_GIS_LEVEL_PREFIX).map(function (level) {
      return NP_GIS_LEVEL_PREFIX[level];
    });
    var nameSet = new Set(npGisActiveLayers.keys());
    loadedGeoJSONLayers.forEach(function (info) {
      if (!info || typeof info.name !== 'string') return;
      if (prefixes.some(function (prefix) { return info.name.indexOf(prefix) === 0; })) {
        nameSet.add(info.name);
      }
    });
    var names = Array.from(nameSet);
    for (var i = 0; i < names.length; i++) {
      await removeNpGisLayer(names[i]);
    }
    setNpGisStatus(names.length > 0 ? 'Cleared ' + names.length + ' layer(s)' : 'Nothing to clear');
    if (names.length > 0) {
      WazeToastr.Alerts.success(scriptName, 'Removed ' + names.length + ' Nepal GIS layer(s)', false, false, 2000);
    }
  }

  /** Safe fetch-before-overwrite refresh for cached Nepal GIS entries in IndexedDB 3. */
  async function refreshNpGisCache() {
    var keys = await idbCacheGetAllKeys(GIS_CACHE_STORE);
    if (!keys.length) {
      setNpGisStatus('Nothing cached to refresh');
      return;
    }
    var updated = 0;
    var failed = 0;
    for (var i = 0; i < keys.length; i++) {
      var dbKey = String(keys[i]);
      setNpGisStatus('Refreshing Nepal GIS cache (' + (i + 1) + '/' + keys.length + ')…');
      try {
        if (dbKey.indexOf('outline:') === 0) {
          var relPath = dbKey.slice('outline:'.length);
          var geojson = await fetchGeoJson(NP_GIS_RAW_BASE + relPath, 30000);
          var flat = npGisFlattenFeatures(geojson);
          if (flat.length > 0) {
            await idbCachePut(GIS_CACHE_STORE, { key: dbKey, ts: Date.now(), features: flat }, GIS_CACHE_MAX_ENTRIES);
            npGisOutlineCache.delete(relPath);
            updated++;
          } else {
            failed++;
          }
        } else if (dbKey.indexOf('kml:') === 0) {
          var kmlPath = dbKey.slice('kml:'.length);
          var text = await fetchText(NP_GIS_RAW_BASE + kmlPath, 30000);
          var collection = npGisParseKml(text);
          if (collection && collection.features && collection.features.length > 0) {
            await idbCachePut(GIS_CACHE_STORE, { key: dbKey, ts: Date.now(), features: collection.features }, GIS_CACHE_MAX_ENTRIES);
            npGisFeatureCache.delete(kmlPath);
            updated++;
          } else {
            failed++;
          }
        }
      } catch (e) {
        failed++;
        console.warn(scriptName + ': Nepal GIS refresh failed for ' + dbKey + ' (keeping cached copy)', e);
      }
    }
    var meta = await idbCacheGetMeta(GIS_CACHE_STORE);
    var dateSuffix = meta.latestTs ? ' · Cached ' + formatCacheDate(meta.latestTs) : '';
    setNpGisStatus('Refreshed ' + updated + ' item(s)' + (failed ? ', ' + failed + ' failed (kept cached)' : '') + dateSuffix);
    if (failed > 0 && updated === 0) {
      WazeToastr.Alerts.warning(scriptName, 'Nepal GIS source unreachable — kept existing cached data.', false, false, 4000);
    } else if (failed > 0) {
      WazeToastr.Alerts.warning(scriptName, 'Nepal GIS cache: updated ' + updated + ', ' + failed + ' failed (cached copies kept).', false, false, 4000);
    } else {
      WazeToastr.Alerts.success(scriptName, 'Refreshed ' + updated + ' Nepal GIS item(s) in IndexedDB.', false, false, 2500);
    }
    if (npGisEnabled && updated > 0) {
      await clearNpGisLayers();
      scheduleNpGisViewportUpdate();
    }
  }

  /* ------------------------------------------------------------------
     "DoR Road Closures (CLOSED)" - fully closed roads published by the
     Department of Roads, drawn as map markers.

     The feed is the flat { "<id>": record } object published by the
     NavNP-Closure-History GitHub Action (a snapshot of the DoR closure
     history) and served through GitHub Pages:
       https://dummydev620.github.io/NavNP-Closure-History/dor_closure_state.json
     A PUBLIC Pages URL is deliberate: this userscript is published, so a token
     for a private repo would be handed to every installer, and the snapshot has
     to be publicly readable for anyone but its author to see the closures at
     all. It also keeps the refresh to one plain GET.
     Every record carries closure_type OPEN | PARTIAL_OPEN | CLOSED and the
     closure's latitude/longitude as STRINGS.

     Only "CLOSED" is drawn, which is what the card promises. The sibling
     navigate_dor_feed.py maps that same field CLOSED -> red, PARTIAL -> yellow,
     OPEN -> green, so widening this later is one predicate and one icon.

     The layer is a plain SDK point layer and is deliberately kept OUT of
     loadedGeoJSONLayers: that list feeds the Style Settings scope and
     label-field pickers and the shift dropdown, none of which mean anything
     for a read-only icon overlay.
     ------------------------------------------------------------------ */
  var CLOSURE_FEED_URL =
    'https://raw.githubusercontent.com/dummydev620/NavNP-Closure-History/refs/heads/master/dor_closure_state.json';
  var CLOSURE_LAYER_NAME = 'NP_DoR_Closures';
  var CLOSURE_STORAGE_KEY = '_wme_nepali_wms_closures';
  var CLOSURE_MIN_ZOOM = 8;             // the markers are only drawn from this zoom up
  var CLOSURE_FETCH_TIMEOUT_MS = 45000; // the whole-country feed, so allow longer than a manifest
  var CLOSURE_REFRESH_MS = 60 * 60 * 1000; // re-fetch the feed once an hour

  // The marker: a red "no entry" disc with a white bar. An inline SVG data URI needs no
  // extra @connect, still renders when the network is down, and cannot be blocked by the
  // page CSP - the same reason the WME SDK's own marker example uses one.
 /* var CLOSURE_ICON =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">' +
        '<circle cx="12" cy="12" r="10" fill="#c62828" stroke="#ffffff" stroke-width="2"/>' +
        '<rect x="6.5" y="10.4" width="11" height="3.2" rx="1.2" fill="#ffffff"/>' +
        '</svg>'
    );*/
    var CLOSURE_ICON =
      'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent(
          '<svg width="24px" height="24px" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10zM7.403 7.403a1 1 0 0 1 1.414 0L12 10.586l3.183-3.183a1 1 0 1 1 1.414 1.414L13.414 12l3.183 3.183a1 1 0 0 1-1.414 1.414L12 13.414l-3.183 3.183a1 1 0 0 1-1.414-1.414L10.586 12 7.403 8.817a1 1 0 0 1 0-1.414z" fill="#c62828" stroke="#ffffff" stroke-width="2"/></svg>'
    );

  var closureEnabled = false;      // the card's master switch (persisted)
  var closureFeed = null;          // { features, records } once fetched, reused on re-enable
  var closureFetchPromise = null;  // the in-flight fetch, so two triggers share one request
  var closureLayerBuilt = false;
  var closureLastUpdated = 0;      // timestamp of the last successful fetch
  var closureRefreshTimer = null;  // the hourly auto-refresh

  function loadClosureState() {
    var saved = npwLoadJson(CLOSURE_STORAGE_KEY, {});
    closureEnabled = !!saved.enabled;
  }

  function saveClosureState() {
    npwSaveJson(CLOSURE_STORAGE_KEY, { enabled: closureEnabled });
  }

  function setClosureStatus(text) {
    var element = document.getElementById('closureStatus');
    if (element) element.textContent = text;
  }

  /** One-line hover tooltip: "NH17 - Landslide - Dhading". */
  function closureTooltip(record) {
    return [record.road_refno, record.closure_reason, record.district]
      .map(function (part) {
        return part === null || part === undefined ? '' : String(part).trim();
      })
      .filter(Boolean)
      .join(' - ');
  }

  // Escapes a value for the popup's innerHTML. The feed carries free text typed by road
  // project staff (Nepali remarks, contact lists), so a value must never be interpolated
  // raw - this is the one place in the feed where markup could come back out.
  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /** The detail table of one closure, in the same shape the WMS popup uses. */
  function closurePopupHtml(record) {
    var rows = [
      ['Road', [record.road_refno, record.road_name].filter(Boolean).join(' \u2014 ')],
      ['Status', record.closure_type],
      ['Reason', record.closure_reason],
      ['District', record.district],
      ['Division', record.division],
      ['Location', record.location],
      ['Link code', record.link_code],
      ['Chainage', [record.chainage, record.end_chainage].filter(Boolean).join(' - ')],
      ['Blocked from', record.date_roadblock_start],
      ['Reopen (estimated)', record.date_roadblock_end_estimated],
      ['Reopened', record.date_roadblock_end],
      ['Repair ETA', record.repair_eta],
      ['Efforts being made', record.efforts_being_made],
      ['Remarks', record.remarks],
      ['Contact', record.contact_person],
      ['Reported by', record.last_updated_by_user_name || record.created_by_user_name],
    ];
    var html = '<table><tbody><tr class="alert-success"><th colspan="2">Road closed</th></tr>';
    rows.forEach(function (row) {
      var value = row[1];
      if (value === null || value === undefined || String(value).trim() === '') return;
      html +=
        '<tr><td>' + escapeHtml(row[0]) + '</td><td>' + escapeHtml(String(value).trim()) + '</td></tr>';
    });
    return html + '</tbody></table>';
  }

  // Keeps every record whose closure_type is exactly "CLOSED" and whose coordinate is
  // usable. The feed's latitude/longitude are strings, so they are converted here; a
  // record with a blank, non-numeric or out-of-range value is dropped rather than placed
  // at 0,0, which would put a phantom closure in the Gulf of Guinea.
  // @returns {{features: Array, records: Map}} the SDK features and featureId -> record.
  function buildClosureFeatures(feed) {
    var features = [];
    var records = new Map();
    var skipped = 0;

    var addRecord = function (record) {
      if (!record || typeof record !== 'object') return;
      if (String(record.closure_type || '').trim().toUpperCase() !== 'CLOSED') return;

      var lon = Number(record.longitude);
      var lat = Number(record.latitude);
      var usable = isFinite(lon) && isFinite(lat) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
      if (!usable || (lat === 0 && lon === 0)) {
        skipped++;
        return;
      }

      var featureId = 'DoR_closure_' + record.id;
      records.set(featureId, record);
      features.push({
        id: featureId,
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lon, lat] },
        // Only what the style context and the popup lookup need: the whole record stays in
        // `records`, so nothing large is copied per marker.
        properties: { closureId: String(record.id), title: closureTooltip(record) },
      });
    };

    if (Array.isArray(feed)) {
      feed.forEach(addRecord);
    } else if (feed && typeof feed === 'object') {
      Object.keys(feed).forEach(function (key) {
        addRecord(feed[key]);
      });
    }

    if (skipped > 0) {
      console.warn(scriptName + ': ' + skipped + ' CLOSED closure(s) skipped - no usable latitude/longitude.');
    }
    return { features: features, records: records };
  }

  /** Downloads the feed and turns it into features. One request per call. */
  function fetchClosureFeed() {
    return npGisFetchText(CLOSURE_FEED_URL, CLOSURE_FETCH_TIMEOUT_MS).then(function (text) {
      return buildClosureFeatures(JSON.parse(text));
    });
  }

  // The record behind a clicked closure feature, or null when the click was not on one of
  // ours. The coordinate is validated here too, because the popup is anchored to it.
  function closureRecordForFeature(featureId) {
    if (!closureFeed || !closureFeed.records) return null;
    var record = closureFeed.records.get(String(featureId));
    if (!record) return null;
    var lon = Number(record.longitude);
    var lat = Number(record.latitude);
    return isFinite(lon) && isFinite(lat) ? record : null;
  }

  // Serializes build/remove/visibility mutations on CLOSURE_LAYER_NAME so rapid checkbox
  // toggles cannot interleave awaits and orphan the layer or trigger InvalidStateError.
  var _closureLayerOpChain = Promise.resolve();
  function enqueueClosureLayerOp(task) {
    _closureLayerOpChain = _closureLayerOpChain.then(task, task).catch(function (e) {
      console.warn(scriptName + ': closure layer operation failed', e);
    });
    return _closureLayerOpChain;
  }

  /** Creates the marker layer and puts the features on it. */
  function buildClosureLayer(features) {
    return enqueueClosureLayerOp(async function () {
      if (!closureEnabled || closureLayerBuilt) return;
      await wmeSDK.Map.addLayer({
        layerName: CLOSURE_LAYER_NAME,
        zIndexing: true,
        styleContext: {
          // The SDK's native hover tooltip. The key is deliberately not named after a
          // FeatureStyle property, so it can only ever be read through ${hoverTitle}.
          hoverTitle: function (context) {
            var properties = (context && context.feature && context.feature.properties) || {};
            return properties.title || 'Road closure';
          },
        },
        styleRules: [
          {
            style: {
              externalGraphic: CLOSURE_ICON,
              graphicWidth: 24,
              graphicHeight: 24,
              graphicOpacity: 1,
              cursor: 'pointer',
              title: '${hoverTitle}',
            },
          },
          {
            // The zoom gate. `display` is the one FeatureStyle value that removes a
            // symbolizer entirely, so the markers simply stop being drawn below
            // CLOSURE_MIN_ZOOM - no feature is added or removed while panning.
            predicate: function (properties, zoomLevel) {
              return zoomLevel < CLOSURE_MIN_ZOOM;
            },
            style: { display: 'none' },
          },
        ],
      });
      // Mark built immediately after addLayer succeeds so any subsequent teardown knows it exists.
      closureLayerBuilt = true;

      if (features.length > 0) {
        await wmeSDK.Map.dangerouslyAddFeaturesToLayerWithoutValidation({ features: features, layerName: CLOSURE_LAYER_NAME });
      }
      await wmeSDK.Map.setLayerZIndex({ layerName: CLOSURE_LAYER_NAME, zIndex: ZIndexes.popup + 20 });
      await wmeSDK.Map.setLayerVisibility({ layerName: CLOSURE_LAYER_NAME, visibility: !!closureEnabled && !!masterLayerToggleOn });
      // Turns on wme-layer-feature-clicked / -mouse-enter / -mouse-leave for this layer only.
      wmeSDK.Events.trackLayerEvents({ layerName: CLOSURE_LAYER_NAME });
    });
  }

  function removeClosureLayer() {
    return enqueueClosureLayerOp(async function () {
      if (!closureLayerBuilt) return;
      try {
        wmeSDK.Events.stopLayerEventsTracking({ layerName: CLOSURE_LAYER_NAME });
      } catch (e) {
        // never tracked - nothing to stop
      }
      try {
        await wmeSDK.Map.removeAllFeaturesFromLayer({ layerName: CLOSURE_LAYER_NAME });
      } catch (e) {
        // already empty
      }
      try {
        await wmeSDK.Map.removeLayer({ layerName: CLOSURE_LAYER_NAME });
      } catch (e) {
        if (!(wmeSDK.Errors && e instanceof wmeSDK.Errors.InvalidStateError)) {
          console.warn(scriptName + ': could not remove the closure layer', e);
        }
      }
      closureLayerBuilt = false;
    });
  }

  // The closure layer also follows the script's master layer-switcher checkbox, so that
  // one checkbox keeps owning every layer the script draws.
  function syncClosureLayerVisibility() {
    return enqueueClosureLayerOp(async function () {
      if (!closureLayerBuilt) return;
      await wmeSDK.Map.setLayerVisibility({
        layerName: CLOSURE_LAYER_NAME,
        visibility: !!closureEnabled && !!masterLayerToggleOn,
      });
    });
  }

  // The GalliMap pin helpers live inside init()'s scope, which syncAllTogglerVisibility
  // (declared out here) cannot see - function declarations hoist within their own
  // function only. init() assigns its pin-visibility function to this hook so the master
  // checkbox can still hide the pin; it stays null until init() has run.
  var syncGalliMapPinVisibilityHook = null;

  function closureCountText() {
    if (!closureFeed) return 'not loaded';
    return closureFeed.features.length + ' CLOSED closure' + (closureFeed.features.length === 1 ? '' : 's');
  }

  /** "Showing 42 CLOSED closures - visible from zoom 8 - updated 14:05". */
  function closureShowingText() {
    var text = 'Showing ' + closureCountText() + ' - visible from zoom ' + CLOSURE_MIN_ZOOM;
    if (!closureLastUpdated) return text;
    var when = new Date(closureLastUpdated);
    return (
      text +
      ' - updated ' +
      String(when.getHours()).padStart(2, '0') +
      ':' +
      String(when.getMinutes()).padStart(2, '0')
    );
  }

  // Re-fetches the feed once an hour, but only while the layer is switched on: with the
  // card off nothing on screen would change, so no request is made. The interval is never
  // cleared - it is one timer for the life of the page, and the check is what gates it.
  function startClosureFeedRefresh() {
    if (closureRefreshTimer) return;
    closureRefreshTimer = setInterval(function () {
      if (closureEnabled) refreshClosureData();
    }, CLOSURE_REFRESH_MS);
  }

  // Shows or hides the markers. The feed is fetched once and kept, so switching the layer
  // off and on again costs no request - the card's Refresh button is the explicit re-fetch.
  async function setClosureLayerEnabled(enabled) {
    closureEnabled = !!enabled;
    saveClosureState();

    if (!closureEnabled) {
      await removeClosureLayer();
      setClosureStatus('Hidden' + (closureFeed ? ' - ' + closureCountText() + ' kept' : ''));
      return;
    }

    if (closureFeed) {
      await buildClosureLayer(closureFeed.features);
      setClosureStatus(closureShowingText());
      return;
    }
    refreshClosureData();
  }

  /** Fetches the feed and rebuilds the layer when the switch is on. */
  function refreshClosureData() {
    if (closureFetchPromise) return closureFetchPromise; // one request, however many triggers
    setClosureStatus('Loading closures\u2026');
    closureFetchPromise = fetchClosureFeed()
      .then(async function (data) {
        closureFeed = data;
        closureLastUpdated = Date.now();
        if (!closureEnabled) return;
        await removeClosureLayer();
        await buildClosureLayer(data.features);
        setClosureStatus(closureShowingText());
      })
      .catch(function (e) {
        var message = e && e.message ? e.message : String(e);
        setClosureStatus('Could not load the closure feed: ' + message);
        console.warn(scriptName + ': could not load the DoR closure feed', e);
        try {
          WazeToastr.Alerts.warning(scriptName, 'Could not load the DoR road-closure feed.', false, false, 5000);
        } catch (warnError) {
          // WazeToastr not ready - the status line above already carries the failure.
        }
      })
      .then(function () {
        closureFetchPromise = null;
      });
    return closureFetchPromise;
  }

  function findGeoJsonLayer(layerName) {
    for (var i = 0; i < loadedGeoJSONLayers.length; i++) {
      if (loadedGeoJSONLayers[i].name === layerName) return loadedGeoJSONLayers[i];
    }
    return null;
  }

  // Translate every coordinate of a GeoJSON geometry in place - the SDK has no
  // geometry.move(). The recursion covers Point/LineString/Polygon/Multi*.
  function translateGeoJsonCoordinates(coordinates, dLon, dLat) {
    if (!coordinates || coordinates.length === 0) return;
    if (typeof coordinates[0] === 'number') {
      coordinates[0] += dLon;
      coordinates[1] += dLat;
      return;
    }
    for (var i = 0; i < coordinates.length; i++) {
      translateGeoJsonCoordinates(coordinates[i], dLon, dLat);
    }
  }

  function translateGeoJsonFeatures(features, dLon, dLat) {
    if (!features) return;
    features.forEach(function (feature) {
      if (!feature || !feature.geometry) return;
      translateGeoJsonCoordinates(feature.geometry.coordinates, dLon, dLat);
      // Keep the precomputed windowing bbox in step with the shifted coordinates,
      // otherwise a shifted layer would be windowed against its old position.
      var box = feature.properties && feature.properties.__bbox;
      if (Array.isArray(box) && box.length === 4) {
        feature.properties.__bbox = [box[0] + dLon, box[1] + dLat, box[2] + dLon, box[3] + dLat];
      }
    });
  }

  // Draw a geometry change: the feature objects are ours, so they can be removed
  // and re-added (the SDK has no "move feature" call).
  async function redrawGeoJsonLayer(info) {
    try {
      await wmeSDK.Map.removeAllFeaturesFromLayer({ layerName: info.name });
      await wmeSDK.Map.dangerouslyAddFeaturesToLayerWithoutValidation({ features: info.sdkFeatures, layerName: info.name });
    } catch (e) {
      console.error(`${scriptName}: could not re-render layer ${info.name}`, e);
    }
  }

  // Helper: shift a GeoJSON layer. `layerName` and `dist` come from the shared shift
  // pad in the "Layer tools" card (the same pad also drives the WMS layers), which is
  // why nothing is read from a dropdown here any more.
  async function shiftGeoJsonLayer(direction, layerName, dist) {
    if (!layerName || !dist) {
      WazeToastr.Alerts.warning('Selection Required', 'Please select a layer and enter a shift distance.', false, false, 2000);
      return;
    }

    // Find the layer
    const layerInfo = loadedGeoJSONLayers.find(l => l.name === layerName);
    if (!layerInfo) return;

    // Find paired layer (boundary/building)
    const layersToShift = [layerInfo];
    const wardNo = layerInfo.wardNo;
    if (wardNo) {
      const pairedLayerName = layerInfo.layerType === 'buildings' 
        ? `LMC_Ward_${wardNo}_Boundary`
        : `LMC_Ward_${wardNo}_Buildings`;
      const pairedLayer = loadedGeoJSONLayers.find(l => l.name === pairedLayerName);
      if (pairedLayer) {
        layersToShift.push(pairedLayer);
      }
    }

    // SDK feature layers always store WGS84 degrees, so the distance is converted
    // from metres to degrees here - the map's own projection is no longer relevant.
    let dx = 0,
      dy = 0; // metres, east / north
    const diag = dist * 0.7071; // sqrt(2)/2 for diagonal

    // Direction convention. SDK features are stored as WGS84 degrees, so +dLon is
    // EAST and +dLat is NORTH, and translating the coordinates moves the drawn
    // content the same way the numbers move. The arrow must therefore move the
    // CONTENTS in its own direction: "left" has to DECREASE the longitude.
    // shiftLayer() (WMS) instead moves the requested BBOX, so its content travels the
    // opposite way and its table is the exact negation of this one (both axes).
    // History: this table was wrongly mirrored for a while (.019 and earlier, and in
    // the pre-merge Nepali-WMS-Layers copy) - left/right plus all four diagonals sent
    // the layer the wrong way. .020 fixed it, .021 restored the mirror by mistake and
    // 2026.09.14.002 puts the correct signs back. Do not negate dx here.
    switch (direction) {
      case 'up': dy = dist; break;
      case 'down': dy = -dist; break;
      case 'left': dx = -dist; break;
      case 'right': dx = dist; break;
      case 'upleft': dx = -diag; dy = diag; break;
      case 'upright': dx = diag; dy = diag; break;
      case 'downleft': dx = -diag; dy = -diag; break;
      case 'downright': dx = diag; dy = -diag; break;
    }

    const centerLat = getMapCenterLat();
    const metersPerDegreeLat = 111320;
    const metersPerDegreeLon = (40075000 * Math.cos((centerLat * Math.PI) / 180)) / 360;
    const dLon = dx / metersPerDegreeLon;
    const dLat = dy / metersPerDegreeLat;

    // Shift all paired layers together
    for (const info of layersToShift) {
      const shiftLayerName = info.name;

      // Offset is kept in degrees so Reset can undo it exactly
      if (!geoJsonLayerOffsets[shiftLayerName]) {
        geoJsonLayerOffsets[shiftLayerName] = { x: 0, y: 0 };
      }
      geoJsonLayerOffsets[shiftLayerName].x += dLon;
      geoJsonLayerOffsets[shiftLayerName].y += dLat;

      // No geometry.move() in the SDK - translate the coordinates, then clear and re-add.
      // With the view filter on, windowLayerFeatures() diffs by feature id only, so we must
      // clear the layer and its cached window ids first so in-view features actually re-render
      // at their shifted coordinates (while still keeping off-screen features off the layer).
      translateGeoJsonFeatures(info.sdkFeatures, dLon, dLat);
      if (lmcViewFilterEnabled) {
        await wmeSDK.Map.removeAllFeaturesFromLayer({ layerName: info.name });
        lmcLayerWindows[info.name] = { box: null, ids: {} };
        await windowLayerFeatures(info, true);
      } else {
        await redrawGeoJsonLayer(info);
      }
    }
    saveGeoJsonOffsetsState();

    const shiftMsg = layersToShift.length > 1 
      ? `Ward ${wardNo} layers shifted ${dist} meters ${direction}`
      : `Layer shifted ${dist} meters ${direction}`;
    WazeToastr.Alerts.info('Layer Shifted', shiftMsg, false, false, 2000);
  }

  // Helper: reset a GeoJSON layer's shift (same shared-pad call style as above).
  async function resetGeoJsonShift(layerName) {
    if (!layerName) {
      WazeToastr.Alerts.warning('Selection Required', 'Please select a layer to reset.', false, false, 2000);
      return;
    }

    // Find the layer
    const layerInfo = loadedGeoJSONLayers.find(l => l.name === layerName);
    if (!layerInfo) return;

    // Find paired layer (boundary/building)
    const layersToReset = [layerInfo];
    const wardNo = layerInfo.wardNo;
    if (wardNo) {
      const pairedLayerName = layerInfo.layerType === 'buildings' 
        ? `LMC_Ward_${wardNo}_Boundary`
        : `LMC_Ward_${wardNo}_Buildings`;
      const pairedLayer = loadedGeoJSONLayers.find(l => l.name === pairedLayerName);
      if (pairedLayer) {
        layersToReset.push(pairedLayer);
      }
    }

    let hasOffset = false;
    for (const info of layersToReset) {
      const resetLayerName = info.name;
      const offset = geoJsonLayerOffsets[resetLayerName];

      if (offset && (offset.x !== 0 || offset.y !== 0)) {
        hasOffset = true;
        // Move back to original position
        translateGeoJsonFeatures(info.sdkFeatures, -offset.x, -offset.y);

        // Reset offset
        delete geoJsonLayerOffsets[resetLayerName];

        // Clear and re-window (or re-render the whole layer when the view filter is off)
        // so in-view features actually move back to their original coordinates.
        if (lmcViewFilterEnabled) {
          await wmeSDK.Map.removeAllFeaturesFromLayer({ layerName: info.name });
          lmcLayerWindows[info.name] = { box: null, ids: {} };
          await windowLayerFeatures(info, true);
        } else {
          await redrawGeoJsonLayer(info);
        }
      }
    }
    if (hasOffset) saveGeoJsonOffsetsState();

    if (hasOffset) {
      const resetMsg = layersToReset.length > 1
        ? `Ward ${wardNo} layers position reset to original`
        : 'Layer position reset to original';
      WazeToastr.Alerts.success('Shift Reset', resetMsg, false, false, 2000);
    } else {
      WazeToastr.Alerts.info('No Shift', 'Layer has no offset to reset.', false, false, 2000);
    }
  }

  async function init() {
      console.log(`${scriptName} initializing.`);
      W = unsafeWindow.W;
      OL = unsafeWindow.OpenLayers;

      // Feature-layer style settings and the ward group's saved state are read before
      // the panel (and therefore before any layer) is built.
      await loadFeatureStyles();
      loadLmcAutoState();
      loadKmcAutoState();
      loadNpGisState();
      loadPostalState();
      loadClosureState();
      loadGeoJsonOffsetsState();

      WMSLayersTechSource.tileSizeG = new OL.Size(512, 512);
    WMSLayersTechSource.resolutions = [
      156543.03390625, 78271.516953125, 39135.7584765625, 19567.87923828125, 9783.939619140625, 4891.9698095703125, 2445.9849047851562, 1222.9924523925781, 611.4962261962891, 305.74811309814453, 152.87405654907226, 76.43702827453613,
      38.218514137268066, 19.109257068634033, 9.554628534317017, 4.777314267158508, 2.388657133579254, 1.194328566789627, 0.5971642833948135, 0.298582141697406, 0.149291070848703, 0.0746455354243515, 0.0373227677121757,
    ];
    ZIndexes.base = W.map.getOLMap().Z_INDEX_BASE.Overlay + 20;
    ZIndexes.overlay = W.map.getOLMap().Z_INDEX_BASE.Overlay + 100;
    ZIndexes.popup = W.map.getOLMap().Z_INDEX_BASE.Overlay + 500;

    /* ------------------------------------------------------------------
       Built-in default shifts - "this service is published in the wrong place".
       Keyed by layer key (the WMSLayerTogglers.* name). The values are metres the
       DRAWN CONTENT has to move, named the way you measure them on the map, so a
       correction can be written down straight away:

         { west: 260, north: 20 }  -> pull the layer 260 m west and 20 m north
         { east: 30, south: 15 }   -> push it 30 m east and 15 m south

       Only WMS layers can be shifted (an external XYZ basemap has no bbox to move).
       The shift is in place before the first tile of that layer is drawn - no manual
       nudging needed after a reload. A shift made by hand with the pad is remembered
       per layer as well, and "Reset Shift" returns to the default below.
       ------------------------------------------------------------------ */
    var WMS_LAYER_SHIFT_PRESETS = {
      // DMG's municipal boundary is published ~260 m east and ~20 m south of its real
      // position, so the content is pulled west and north until it lines up with WME.
      wms_dmg_municipality: { west: 250, north: 25 },
      wms_dmg_districts: { west: 250, north: 25 },
    };

    // adresy WMS služeb * WMS service addresses
    // var service_wms_PL2023 = {
    //   type: 'WMS',
    //   url: 'https://geoserver.softwel.com.np/geoserver/ows/wms?CQL_FILTER=dyear%3D%272023%27',
    //   attribution: '© DoR / Softwel.com.np',
    //   comment: 'ssrn_PavementLayer2023',
    // };

    var service_wms_softwel = {
      type: 'WMS',
      url: 'https://geoserver.softwel.com.np/geoserver/ows/wms?',
      attribution: '© DoR Nepal/Softwel.com.np',
      comment: 'geoserver softwel.com.np',
    };

    var service_wms_geoportal = {
      type: 'WMS',
      url: 'https://admin.nationalgeoportal.gov.np/geoserver/wms?',
      attribution: '© National Geoportal Nepal',
      comment: 'Municipalities names and boundaries',
    };
    var service_wms_dmgnepal = {
      type: 'WMS',
      url: 'http://gis.dmgnepal.gov.np:8080/geoserver/dmg/wms?',
      attribution: '© Department of Mines and Geology Nepal',
      comment: 'Municipalities names and boundaries',
    };
    // var service_wms_geo_lalitpur = {
    //   type: 'WMS_4326',
    //   url: 'http://localhost:8080/geoserver/geo-lalitpur/wms?',
    //   attribution: '© Geonp.com.np / LMC',
    //   comment: 'Lalitpur House numbers and boundaries',
    // };

    //skupiny vrstev v menu * MapTile service addresses
    var service_xyz_livemap = {
      type: 'XYZ',
      url: ['https://worldtiles1.waze.com/tiles/${z}/${x}/${y}.png?highres=true', 'https://worldtiles2.waze.com/tiles/${z}/${x}/${y}.png?highres=true', 'https://worldtiles3.waze.com/tiles/${z}/${x}/${y}.png?highres=true'],
      attribution: "© 2006-2023 Waze Mobile. Všechna práva vyhrazena. <a href='https://www.waze.com/legal/notices' target='_blank'>Poznámky</a>",
      comment: 'Waze Livemapa',
    };
    var service_xyz_google = {
      type: 'XYZ',
      url: [
        'https://mts0.googleapis.com/vt/lyrs=m&x=${x}&y=${y}&z=${z}',
        'https://mts1.googleapis.com/vt/lyrs=m&x=${x}&y=${y}&z=${z}',
        'https://mts2.googleapis.com/vt/lyrs=m&x=${x}&y=${y}&z=${z}',
        'https://mts3.googleapis.com/vt/lyrs=m&x=${x}&y=${y}&z=${z}',
      ],
      attribution: "Mapová data ©2023 GeoBasis-DE/BKG (©2009),Google <a href='https://www.google.com/intl/cs_cz/help/terms_maps.html' target='_blank'>Terms and conditions</a>",
      comment: 'Google Mapy',
    };
    var service_xyz_google_terrain = {
      type: 'XYZ',
      url: [
        'https://mts0.googleapis.com/vt/lyrs=p&x=${x}&y=${y}&z=${z}',
        'https://mts1.googleapis.com/vt/lyrs=p&x=${x}&y=${y}&z=${z}',
        'https://mts2.googleapis.com/vt/lyrs=p&x=${x}&y=${y}&z=${z}',
        'https://mts3.googleapis.com/vt/lyrs=p&x=${x}&y=${y}&z=${z}',
      ],
      attribution: "Mapová data ©2023 GeoBasis-DE/BKG (©2009),Google <a href='https://www.google.com/intl/cs_cz/help/terms_maps.html' target='_blank'>Terms and conditions</a>",
      comment: 'Google Terénní Mapy',
    };
    var service_xyz_google_hybrid = {
      type: 'XYZ',
      url: [
        'https://mts0.googleapis.com/vt/lyrs=y&x=${x}&y=${y}&z=${z}',
        'https://mts1.googleapis.com/vt/lyrs=y&x=${x}&y=${y}&z=${z}',
        'https://mts2.googleapis.com/vt/lyrs=y&x=${x}&y=${y}&z=${z}',
        'https://mts3.googleapis.com/vt/lyrs=y&x=${x}&y=${y}&z=${z}',
      ],
      attribution: "Snímky ©2023 Landsat / Copernicus, Google, GEODIS Brno, Mapová data ©2023 GeoBasis-DE/BKG (©2009),Google <a href='https://www.google.com/intl/cs_cz/help/terms_maps.html' target='_blank'>Terms and conditions</a>",
      comment: 'Google Hybridní Mapy',
    };
    var service_xyz_google_streetview = {
      type: 'XYZ',
      url: [
        'https://mts0.google.com/mapslt?lyrs=svv&&x=${x}&y=${y}&z=${z}&style=40',
        'https://mts1.google.com/mapslt?lyrs=svv&&x=${x}&y=${y}&z=${z}&style=40',
        'https://mts2.google.com/mapslt?lyrs=svv&&x=${x}&y=${y}&z=${z}&style=40',
        'https://mts3.google.com/mapslt?lyrs=svv&&x=${x}&y=${y}&z=${z}&style=40',
      ],
      attribution: "Google <a href='https://www.google.com/intl/cs_cz/help/terms_maps.html' target='_blank'>Terms and conditions</a>",
      comment: 'Google Streetview',
    };
    var service_xyz_osm = {
      type: 'XYZ',
      maxZoom: 20,
      url: ['https://tile.openstreetmap.org/${z}/${x}/${y}.png'],
      attribution: "© Contributors <a href='https://www.openstreetmap.org/copyright' target='_blank'>OpenStreetMap</a>",
      comment: 'OpenStreetMaps',
    };
    var service_xyz_kmc_ortho = {
      type: 'XYZ',
      maxZoom: 22,
      url: ['https://kmcmap.kathmandu.gov.np/data/Whole_KMC_final/${z}/${x}/${y}.webp'],
      attribution: "© Kathmandu Metropolitan City (KMC)",
      comment: 'KMC Orthophoto',
    };
    var service_xyz_april = {
      type: 'XYZ',
      maxZoom: 19,
      url: [
        'https://worldtiles1.waze.com/tiles/${z}/${x}/${y}.png?highres=true',
        'https://mts0.googleapis.com/vt/lyrs=m&z=${z}&x=${x}&y=${y}',
        'https://mts0.googleapis.com/vt/lyrs=p&z=${z}&x=${x}&y=${y}',
        'https://tile.openstreetmap.org/${z}/${x}/${y}.png',
      ],
      attribution: 'mišmaš',
      comment: 'mišmaš',
    };

    //skupiny vrstev v menu * layer groups in the menu
    // WME's layer switcher is a shadow-DOM web component, so the checkboxes are created
    // through wmeSDK.LayerSwitcher instead of hand-made DOM. The SDK exposes a flat
    // checkbox list (there is no group API), so each group name is kept as a label
    // prefix to keep the list organised and ordered.
    var groupTogglerPlaces = 'NP Places';
    var groupTogglerRoad = 'NP Roads';
    var groupTogglerHNS = 'NP Metric HNs';
    var groupTogglerNames = 'NP names and addresses';
    var groupTogglerBorders = 'NP Borders';
    var groupTogglerExternal = 'External Maps!!!';

    //vrstvy v menu * layers in the menu
    /************************How To add LayerTogglers***************************
	WMSLayerTogglers.*(1)* = addLayerToggler(groupTogglerPlaces, "*(2)*", false, [addNewLayer("*(1)*", *(3)*, "*(4)*")]);
	INDEX:
	*(1)* : LAYER NAME
	*(2)* : LAYER DISPLAY NAME AT LIST
	*(3)* : SERVICE URL NAME TO PULL DATA FROM
	*(4)* : SERVICE URL LAYER NAME TO PULL DATA FROM
	****************************************************************************/

    //MÍSTA * PLACES
    WMSLayerTogglers.wms_rivers = addLayerToggler(groupTogglerPlaces, 'Rivers', false, [addNewLayer('wms_rivers', service_wms_softwel, 'ssrn:ssrn_major_river,npgp:river_nepal')]);
    WMSLayerTogglers.wms_airport = addLayerToggler(groupTogglerPlaces, 'Geoportal Airports', false, [addNewLayer('wms_airport', service_wms_geoportal, 'geonode:Transportation', ZIndexes.popup)]);
    // Separate education facility layers to avoid duplicate labels
    WMSLayerTogglers.wms_prtmp_education = addLayerToggler(groupTogglerPlaces, 'Education Facilities (PRTMP)', false, [addNewLayer('wms_prtmp_education', service_wms_softwel, 'prtmp_01:prtmp_education', ZIndexes.popup)]);
    WMSLayerTogglers.wms_prtmp_health = addLayerToggler(groupTogglerPlaces, 'Health Facilities (PRTMP)', false, [addNewLayer('wms_prtmp_health', service_wms_softwel, 'prtmp_01:health_facilities', ZIndexes.popup)]);
    WMSLayerTogglers.wms_geoportal_health = addLayerToggler(groupTogglerPlaces, 'Health Facilities (Geoportal)', false, [addNewLayer('wms_geoportal_health', service_wms_geoportal, 'geonode:health_facilities', ZIndexes.popup)]);
    WMSLayerTogglers.wms_geoportal_police = addLayerToggler(groupTogglerPlaces, 'Police Units (Geoportal)', false, [addNewLayer('wms_geoportal_police', service_wms_geoportal, 'geonode:All_Nepal_Final_short', ZIndexes.popup)]);
    WMSLayerTogglers.wms_prtmp_palika = addLayerToggler(groupTogglerPlaces, 'Palika Centre (PRTMP)', false, [addNewLayer('wms_prtmp_palika', service_wms_softwel, 'prtmp_01:palika_center,prtmp_01:palika_center_name', ZIndexes.popup)]);
    WMSLayerTogglers.wms_prtmp_ward = addLayerToggler(groupTogglerPlaces, 'Ward Centre (PRTMP)', false, [addNewLayer('wms_prtmp_ward', service_wms_softwel, 'prtmp_01:prtmp_ward_center', ZIndexes.popup)]);
    WMSLayerTogglers.wms_prtmp_tourist = addLayerToggler(groupTogglerPlaces, 'Tourist Attraction', false, [addNewLayer('wms_prtmp_tourist', service_wms_softwel, 'prtmp_01:tourist_attraction', ZIndexes.popup)]);
    WMSLayerTogglers.wms_prtmp_customs = addLayerToggler(groupTogglerPlaces, 'Customs Office', false, [addNewLayer('wms_prtmp_customs', service_wms_softwel, 'prtmp_01:trade_transit', ZIndexes.popup)]);

    //SILNICE * ROAD
    WMSLayerTogglers.wms_PL2023 = addLayerToggler(groupTogglerRoad, 'SSRN Highway 2023', false, [addNewLayer('wms_PL2023', service_wms_softwel, 'ssrn:ssrn_pavementstatus', "dyear='2023'")]);
    WMSLayerTogglers.wms_PL2026 = addLayerToggler(groupTogglerRoad, 'SSRN Highway 2026', false, [addNewLayer('wms_PL2026', service_wms_softwel, 'ssrn:ssrn_pavementstatus', "dyear='2026'")]);
    WMSLayerTogglers.wms_ROW2025 = addLayerToggler(groupTogglerRoad, 'SSRN ROW NH Links 25', false, [addNewLayer('wms_ROW2025', service_wms_softwel, 'row:row_nh_links', "dyear='2025'")]);
    WMSLayerTogglers.wms_PRTMP_NH = addLayerToggler(groupTogglerRoad, 'NH 2023 (BSM/PRTMP)', false, [addNewLayer('wms_PRTMP_NH', service_wms_softwel, 'prtmp_01:road_network,prtmp_01:road_network_name', "road_class='NH';road_class='NH'")]);
    WMSLayerTogglers.wms_PRTMP_PH = addLayerToggler(groupTogglerRoad, 'PH 2023 (BSM/PRTMP)', false, [addNewLayer('wms_PRTMP_PH', service_wms_softwel, 'prtmp_01:road_network,prtmp_01:road_network_name', "road_class='PH';road_class='PH'")]);
    WMSLayerTogglers.wms_PRTMP_PR = addLayerToggler(groupTogglerRoad, 'PR 2023 (BSM/PRTMP)', false, [addNewLayer('wms_PRTMP_PR', service_wms_softwel, 'prtmp_01:road_network,prtmp_01:road_network_name', "road_class='PR';road_class='PR'")]);
    WMSLayerTogglers.wms_BSM_Bridge = addLayerToggler(groupTogglerRoad, 'Bridges (BSM)', false, [addNewLayer('wms_BSM_Bridge', service_wms_softwel, 'bsm:bsm_nc_primary_detail,bsm:nc_primary_detail_code,bsm:bsm_bi_primary_detail', ZIndexes.popup)]);
    WMSLayerTogglers.wms_prtmp_bridge = addLayerToggler(groupTogglerRoad, 'Bridges (PRTMP)', false, [addNewLayer('wms_prtmp_bridge', service_wms_softwel, 'prtmp_01:bridge_inventory_local,prtmp_01:local_bridge,prtmp_01:major_bridge', ZIndexes.popup)]);

    //Metric HNs
        // Dhangadhi
    WMSLayerTogglers.wms_DhangadhiMetricHNS_mun_road = addLayerToggler(groupTogglerHNS, 'Dhangadhi Mun Road', false, [addNewLayer('wms_DhangadhiMetricHNS_mun_road', service_wms_softwel, 'MetricHNS:mun_road', "mun_code = 70813"),addNewLayer('wms_DhangadhiMetricHNS_mun_road', service_wms_softwel, 'MetricHNS:mun_road_noname', "mun_code = 70813")]);
    WMSLayerTogglers.wms_DhangadhiMetricHNS_HNS = addLayerToggler(groupTogglerHNS, 'Dhangadhi House Numbers', false, [addNewLayer('wms_DhangadhiMetricHNS_HNS', service_wms_softwel, 'MetricHNS:hh', 'mun_code = 70813')]);
    WMSLayerTogglers.wms_DhangadhiWards = addLayerToggler(groupTogglerHNS, 'Dhangadhi Wards', false, [addNewLayer('wms_DhangadhiWards', service_wms_softwel, 'MetricHNS:mhns_basemap_ward_boundary_polygon', "loc_code='70813'")]);
// Ghodaghodi
    WMSLayerTogglers.wms_GhodaghodiMetricHNS_mun_road = addLayerToggler(groupTogglerHNS, 'Ghodaghodi Mun Road', false, [addNewLayer('wms_GhodaghodiMetricHNS_mun_road', service_wms_softwel, 'MetricHNS:mun_road', "mun_code = 70805"),addNewLayer('wms_GhodaghodiMetricHNS_mun_road', service_wms_softwel, 'MetricHNS:mun_road_noname', "mun_code = 70805")]);
    WMSLayerTogglers.wms_GhodaghodiMetricHNS_HNS = addLayerToggler(groupTogglerHNS, 'Ghodaghodi House Numbers', false, [addNewLayer('wms_GhodaghodiMetricHNS_HNS', service_wms_softwel, 'MetricHNS:hh', 'mun_code = 70805')]);
    WMSLayerTogglers.wms_GhodaghodiWards = addLayerToggler(groupTogglerHNS, 'Ghodaghodi Wards', false, [addNewLayer('wms_GhodaghodiWards', service_wms_softwel, 'MetricHNS:mhns_basemap_ward_boundary_polygon', "loc_code='70805'")]);
 // Nepalgunj   
    WMSLayerTogglers.wms_NepalgunjMetricHNS_mun_road = addLayerToggler(groupTogglerHNS, 'Nepalgunj Mun Road', false, [addNewLayer('wms_NepalgunjMetricHNS_mun_road', service_wms_softwel, 'MetricHNS:mun_road', "mun_code = 51106"),addNewLayer('wms_NepalgunjMetricHNS_mun_road', service_wms_softwel, 'MetricHNS:mun_road_noname', "mun_code = 51106")]);
    WMSLayerTogglers.wms_NepalgunjMetricHNS_HNS = addLayerToggler(groupTogglerHNS, 'Nepalgunj House Numbers', false, [addNewLayer('wms_NepalgunjMetricHNS_HNS', service_wms_softwel, 'MetricHNS:hh', 'mun_code = 51106')]);
    WMSLayerTogglers.wms_NepalgunjWards = addLayerToggler(groupTogglerHNS, 'Nepalgunj Wards', false, [addNewLayer('wms_NepalgunjWards', service_wms_softwel, 'MetricHNS:mhns_basemap_ward_boundary_polygon', "loc_code='51106'")]);

    //ČÚZK NÁZVY A ADRESY * ČÚZK NAMES AND ADDRESSES
    WMSLayerTogglers.wms_mun_name = addLayerToggler(groupTogglerNames, 'BSM Municipality Names', false, [addNewLayer('wms_mun_name', service_wms_softwel, 'bsm:bsm_localbodies_label')]);
    WMSLayerTogglers.wms_junction_name = addLayerToggler(groupTogglerNames, 'SSRN Junction Names', false, [addNewLayer('wms_junction_name', service_wms_softwel, 'ssrn:ssrn_junction_name')]);

    //ČÚZK HRANICE * BORDER BOARD
    WMSLayerTogglers.wms_geonational = addLayerToggler(groupTogglerBorders, 'Geoportal National Border', false, [addNewLayer('wms_geonational', service_wms_geoportal, 'geonode:nepal')]);
    WMSLayerTogglers.wms_geoprovince = addLayerToggler(groupTogglerBorders, 'Geoportal Province Border', false, [addNewLayer('wms_geoprovince', service_wms_geoportal, 'geonode:province0')]);
    WMSLayerTogglers.wms_geodistrict = addLayerToggler(groupTogglerBorders, 'Geoportal District Border', false, [addNewLayer('wms_geodistrict', service_wms_geoportal, 'geonode:districts0')]);
    WMSLayerTogglers.wms_geomunicipality = addLayerToggler(groupTogglerBorders, 'Geoportal Municipality Border', false, [addNewLayer('wms_geomunicipality', service_wms_geoportal, 'geonode:local_unit_nameupdated_wgs')]);
    WMSLayerTogglers.wms_geoward = addLayerToggler(groupTogglerBorders, 'Geoportal Ward Border', false, [addNewLayer('wms_geoward', service_wms_geoportal, 'geonode:ward_nameupdated_wgs')]);
    
    WMSLayerTogglers.wms_national = addLayerToggler(groupTogglerBorders, 'SSRN National Border', false, [addNewLayer('wms_national', service_wms_softwel, 'ssrn:ssrn_national_boundary_line')]);
    WMSLayerTogglers.wms_province = addLayerToggler(groupTogglerBorders, 'SSRN Province Border', false, [addNewLayer('wms_province', service_wms_softwel, 'ssrn:ssrn_province_line')]);
    WMSLayerTogglers.wms_district = addLayerToggler(groupTogglerBorders, 'SSRN District Border', false, [addNewLayer('wms_district', service_wms_softwel, 'ssrn:ssrn_district_boundary_line')]);
    WMSLayerTogglers.wms_municipality = addLayerToggler(groupTogglerBorders, 'BSM Municipality Border', false, [addNewLayer('wms_municipality', service_wms_softwel, 'bsm:bsm_localbodies_line')]);
    WMSLayerTogglers.wms_dmg_states = addLayerToggler(groupTogglerBorders, 'DMG Province Border', false, [addNewLayer('wms_dmg_states', service_wms_dmgnepal, 'dmg:states')]);
    WMSLayerTogglers.wms_dmg_districts = addLayerToggler(groupTogglerBorders, 'DMG District Border', false, [addNewLayer('wms_dmg_districts', service_wms_dmgnepal, 'dmg:districts')]);
    WMSLayerTogglers.wms_dmg_municipality = addLayerToggler(groupTogglerBorders, 'DMG Municipality Border', false, [addNewLayer('wms_dmg_municipality', service_wms_dmgnepal, 'dmg:locallevels')]);

    //EXTERNÍ MAPY * EXTERNAL MAPS
    WMSLayerTogglers.xyz_livemap = addLayerToggler(groupTogglerExternal, 'Waze LiveMap', false, [addNewLayer('xyz_livemap', service_xyz_livemap)]);
    WMSLayerTogglers.xyz_google = addLayerToggler(groupTogglerExternal, 'Google Maps', false, [addNewLayer('xyz_google', service_xyz_google)]);
    WMSLayerTogglers.xyz_google_terrain = addLayerToggler(groupTogglerExternal, 'Google Terrain Maps', false, [addNewLayer('xyz_google_terrain', service_xyz_google_terrain)]);
    WMSLayerTogglers.xyz_google_hybrid = addLayerToggler(groupTogglerExternal, 'Google Hybrid Maps', false, [addNewLayer('xyz_google_hybrid', service_xyz_google_hybrid)]);
    WMSLayerTogglers.xyz_google_streetview = addLayerToggler(groupTogglerExternal, 'Google StreetView', false, [addNewLayer('xyz_google_streetview', service_xyz_google_streetview, null, ZIndexes.popup)]);
    WMSLayerTogglers.xyz_osm = addLayerToggler(groupTogglerExternal, 'OpenStreetMaps', false, [addNewLayer('xyz_osm', service_xyz_osm)]);
    WMSLayerTogglers.xyz_kmc_ortho = addLayerToggler(groupTogglerExternal,'KMC Orthophoto',false,[addNewLayer('xyz_kmc_ortho', service_xyz_kmc_ortho)]);
    WMSLayerTogglers.xyz_april = addLayerToggler(groupTogglerExternal, 'Apríl !!!', false, [addNewLayer('xyz_april', service_xyz_april)]);


    // --- Layer switcher: ONE master checkbox for the whole script; the individual
    //     layers live in the script's own sidebar tab (Croatian WMS pattern) ---
    await refreshMapCenterLat();
    masterLayerToggleOn = loadMasterToggleState();
    restoreLayerTogglerStates(); // only loads the per-layer checkbox state
    await registerMasterLayerCheckbox();

    // Fired by the SDK when the user toggles the master checkbox.
    wmeSDK.Events.on({
      eventName: 'wme-layer-checkbox-toggled',
      eventHandler: function (evt) {
        if (!evt || evt.name !== scriptName) return; // not our master checkbox
        masterLayerToggleOn = !!evt.checked;
        saveMasterToggleState(masterLayerToggleOn);
        syncAllTogglerVisibility();
      },
    });

    // --- SDK keyboard shortcuts (one per layer toggler) ---
    migrateLegacyShortcuts();
    await initializeSDKShortcuts();
    startShortcutKeySync();
    /*********************  start of popup code ***************************/
    // --- WMS GetFeatureInfo popup for SSRN Pavement Layer ---
    // const map = W.map.getOLMap();
    // Note: wmeSDK.Map APIs used for map extent/size; OL2 map kept only where no SDK alternative exists

    // Helper: get all visible supported WMS layers for popup
    function getAllVisibleWMSLayerInfo() {
      const supported = [
        { key: 'wms_rivers', service: service_wms_softwel, queryLayer: 'ssrn:ssrn_major_river,npgp:river_nepal', displayName: 'Rivers', formatFn: (feature) => formatFeatureInfo('RIVER', feature) },
        { key: 'wms_prtmp_education', service: service_wms_softwel, queryLayer: 'prtmp_01:prtmp_education', displayName: 'Education Facilities (PRTMP)', formatFn: (feature) => formatFeatureInfo('EDUCATION', feature) },
        { key: 'wms_prtmp_health', service: service_wms_softwel, queryLayer: 'prtmp_01:health_facilities', displayName: 'Health Facilities (PRTMP)', formatFn: (feature) => formatFeatureInfo('HEALTH', feature) },
// layers from nationalgeoportal.gov.np (Geoportal)
        { key: 'wms_geoportal_health', service: service_wms_geoportal, queryLayer: 'geonode:health_facilities', displayName: 'Health Facilities (Geoportal)', formatFn: (feature) => formatFeatureInfo('GEO_HEALTH', feature) },
        { key: 'wms_geoportal_police', service: service_wms_geoportal, queryLayer: 'geonode:All_Nepal_Final_short', displayName: 'Police Units (Geoportal)', formatFn: (feature) => formatFeatureInfo('GEO_POLICE', feature) },
        { key: 'wms_geoprovince', service: service_wms_geoportal, queryLayer: 'geonode:province0', displayName: 'Geoportal Province Border', formatFn: (feature) => formatFeatureInfo('GEO_PROVINCE', feature) },
        { key: 'wms_geodistrict', service: service_wms_geoportal, queryLayer: 'geonode:districts0', displayName: 'Geoportal District Border', formatFn: (feature) => formatFeatureInfo('GEO_DISTRICT', feature) },
        { key: 'wms_geomunicipality', service: service_wms_geoportal, queryLayer: 'geonode:local_unit_nameupdated_wgs', displayName: 'Geoportal Municipality Border', formatFn: (feature) => formatFeatureInfo('GEO_MUNICIPALITY', feature) },
        { key: 'wms_geoward', service: service_wms_geoportal, queryLayer: 'geonode:ward_nameupdated_wgs', displayName: 'Geoportal Ward Border', formatFn: (feature) => formatFeatureInfo('GEO_WARD', feature) },
// layers from prtmp_01 (Softwel)
        { key: 'wms_prtmp_palika', service: service_wms_softwel, queryLayer: 'prtmp_01:palika_center', displayName: 'Palika Centre (PRTMP)', formatFn: (feature) => formatFeatureInfo('PALIKA', feature) },
        { key: 'wms_prtmp_ward', service: service_wms_softwel, queryLayer: 'prtmp_01:prtmp_ward_center', displayName: 'Ward Centre (PRTMP)', formatFn: (feature) => formatFeatureInfo('WARD', feature) },
        { key: 'wms_prtmp_tourist', service: service_wms_softwel, queryLayer: 'prtmp_01:tourist_attraction', displayName: 'Tourist Attraction', formatFn: (feature) => formatFeatureInfo('TOURIST', feature) },
        { key: 'wms_prtmp_customs', service: service_wms_softwel, queryLayer: 'prtmp_01:trade_transit', displayName: 'Customs Office', formatFn: (feature) => formatFeatureInfo('CUSTOMS', feature) },
        { key: 'wms_PL2023', service: service_wms_softwel, queryLayer: 'ssrn:ssrn_pavementstatus', displayName: 'SSRN Highway 2023', formatFn: (feature) => formatFeatureInfo('SSRN', feature), cqlFilter: "dyear='2023'" },
        { key: 'wms_PL2026', service: service_wms_softwel, queryLayer: 'ssrn:ssrn_pavementstatus', displayName: 'SSRN Highway 2026', formatFn: (feature) => formatFeatureInfo('SSRN', feature), cqlFilter: "dyear='2026'" },
        { key: 'wms_ROW2025', service: service_wms_softwel, queryLayer: 'row:row_nh_links', displayName: 'SSRN ROW NH Links 25', formatFn: (feature) => formatFeatureInfo('ROW', feature), cqlFilter: "dyear='2025'" },
        { key: 'wms_PRTMP_NH', service: service_wms_softwel, queryLayer: 'prtmp_01:road_network', displayName: 'NH 2023 (BSM/PRTMP)', formatFn: (feature) => formatFeatureInfo('BSM', feature), cqlFilter: "road_class='NH'" },
        { key: 'wms_PRTMP_PH', service: service_wms_softwel, queryLayer: 'prtmp_01:road_network', displayName: 'PH 2023 (BSM/PRTMP)', formatFn: (feature) => formatFeatureInfo('BSM', feature), cqlFilter: "road_class='PH'" },
        { key: 'wms_PRTMP_PR', service: service_wms_softwel, queryLayer: 'prtmp_01:road_network', displayName: 'PR 2023 (BSM/PRTMP)', formatFn: (feature) => formatFeatureInfo('BSM', feature), cqlFilter: "road_class='PR'" },
        {
          key: 'wms_BSM_Bridge',
          service: service_wms_softwel,
          queryLayer: 'bsm:bsm_nc_primary_detail,bsm:nc_primary_detail_code,bsm:bsm_bi_primary_detail',
          displayName: 'Bridges (BSM)',
          formatFn: (feature) => formatFeatureInfo('BRIDGE', feature),
        },
        {
          key: 'wms_prtmp_bridge',
          service: service_wms_softwel,
          queryLayer: 'prtmp_01:bridge_inventory_local,prtmp_01:local_bridge,prtmp_01:major_bridge',
          displayName: 'Bridges (PRTMP)',
          formatFn: (feature) => formatFeatureInfo('BRIDGE', feature),
        },
        {
          key: 'wms_DhangadhiMetricHNS_mun_road',
          service: service_wms_softwel,
          queryLayer: 'MetricHNS:mun_road,MetricHNS:mun_road_noname',
          displayName: 'Dhangadhi Mun Road',
          formatFn: (feature) => formatFeatureInfo('MUN_ROAD', feature),
        },
        {
          key: 'wms_GhodaghodiMetricHNS_mun_road',
          service: service_wms_softwel,
          queryLayer: 'MetricHNS:mun_road,MetricHNS:mun_road_noname',
          displayName: 'Ghodaghodi Mun Road',
          formatFn: (feature) => formatFeatureInfo('MUN_ROAD', feature),
        },
        {
          key: 'wms_NepalgunjMetricHNS_mun_road',
          service: service_wms_softwel,
          queryLayer: 'MetricHNS:mun_road,MetricHNS:mun_road_noname',
          displayName: 'Nepalgunj Mun Road',
          formatFn: (feature) => formatFeatureInfo('MUN_ROAD', feature),
        },
        {
          key: 'wms_DhangadhiMetricHNS_HNS',
          service: service_wms_softwel,
          queryLayer: 'MetricHNS:hh',
          displayName: 'Dhangadhi Metric HNS',
          formatFn: (feature) => formatFeatureInfo('METRIC_HNS', feature),
        },
        {
          key: 'wms_GhodaghodiMetricHNS_HNS',
          service: service_wms_softwel,
          queryLayer: 'MetricHNS:hh',
          displayName: 'Ghodaghodi Metric HNS',
          formatFn: (feature) => formatFeatureInfo('METRIC_HNS', feature),
        },
        {
          key: 'wms_NepalgunjMetricHNS_HNS',
          service: service_wms_softwel,
          queryLayer: 'MetricHNS:hh',
          displayName: 'Nepalgunj Metric HNS',
          formatFn: (feature) => formatFeatureInfo('METRIC_HNS', feature),
        },
      ];
      const visible = [];
      for (const s of supported) {
        const toggler = WMSLayerTogglers[s.key];
        if (!toggler) {
          continue;
        }
        const layer = toggler.layerArray && toggler.layerArray[0] && toggler.layerArray[0].layer;
        if (layer && layer.getVisibility()) {
          visible.push({ layer, service: s.service, queryLayer: s.queryLayer, formatFn: s.formatFn, key: s.key, displayName: s.displayName, cqlFilter: s.cqlFilter });
        }
      }
      return visible;
    }

    // Helper: build GetFeatureInfo URL for any supported WMS layer (supports both EPSG:3857 and EPSG:4326,
    // both WMS 1.1.1 [SRS/X/Y, lon-lat BBOX] and WMS 1.3.0 [CRS/I/J, lat-lon BBOX for EPSG:4326],
    // and any active WMS shift offset stored in wmsLayerOffsets).
    async function buildGetFeatureInfoUrl(service, queryLayer, evt, cqlFilter = null, layer = null) {
      const wmsUrl = service.url;
      // getMapExtent() returns [west, south, east, north] in WGS84 degrees
      const extent = await wmeSDK.Map.getMapExtent();
      const mapEl = await wmeSDK.Map.getMapViewportElement();
      const width = mapEl.offsetWidth;
      const height = mapEl.offsetHeight;

      const is4326 = service.type === 'WMS_4326' || service.crs === 'EPSG:4326';
      const crs = is4326 ? 'EPSG:4326' : 'EPSG:3857';
      const version = service.version || (is4326 ? '1.1.1' : '1.3.0');
      const isV13 = String(version).startsWith('1.3');
      const rawOffset = layer && wmsLayerOffsets ? wmsLayerOffsets[layer.name] : null;
      const hasOffset = !!(rawOffset && (rawOffset.x || rawOffset.y));

      let bbox;
      let x;
      let y;
      if (is4326) {
        let [west, south, east, north] = extent;
        // Derive screen pixel from unshifted click vs viewport first, then shift BBOX just like
        // patchWMSLayerGetURL so the queried point lines up with the shifted tile on screen.
        x = Math.round(((evt.lon - west) / (east - west)) * width);
        y = Math.round(((north - evt.lat) / (north - south)) * height);
        if (hasOffset) {
          const per = wmsMetersPerDegree();
          const offLon = wmsMapIs4326() ? rawOffset.x : rawOffset.x / per.lon;
          const offLat = wmsMapIs4326() ? rawOffset.y : rawOffset.y / per.lat;
          west += offLon;
          east += offLon;
          south += offLat;
          north += offLat;
        }
        // WMS 1.3.0 + EPSG:4326 uses lat,lon axis order; WMS 1.1.1 uses lon,lat.
        bbox = isV13
          ? `${south},${west},${north},${east}`
          : `${west},${south},${east},${north}`;
      } else {
        // Convert WGS84 degrees -> EPSG:3857 (Web Mercator) meters
        const toMercX = (lon) => (lon * 20037508.34) / 180;
        const toMercY = (lat) => Math.log(Math.tan(((90 + lat) * Math.PI) / 360)) * 6378137;
        let bboxLeft = toMercX(extent[0]);
        let bboxRight = toMercX(extent[2]);
        let bboxBottom = toMercY(extent[1]);
        let bboxTop = toMercY(extent[3]);
        const clickMercX = toMercX(evt.lon);
        const clickMercY = toMercY(evt.lat);
        x = Math.round(((clickMercX - bboxLeft) / (bboxRight - bboxLeft)) * width);
        y = Math.round(((bboxTop - clickMercY) / (bboxTop - bboxBottom)) * height);
        if (hasOffset) {
          const per = wmsMetersPerDegree();
          const offX = wmsMapIs4326() ? rawOffset.x * per.lon : rawOffset.x;
          const offY = wmsMapIs4326() ? rawOffset.y * per.lat : rawOffset.y;
          bboxLeft += offX;
          bboxRight += offX;
          bboxBottom += offY;
          bboxTop += offY;
        }
        bbox = `${bboxLeft},${bboxBottom},${bboxRight},${bboxTop}`;
      }

      // Handle CQL filters - priority: parameter > service URL
      let cql = '';
      if (cqlFilter) {
        cql = 'CQL_FILTER=' + encodeURIComponent(cqlFilter);
        console.log('[WMS DEBUG] Using layer-specific CQL filter for GetFeatureInfo:', cqlFilter);
      } else if (wmsUrl.includes('CQL_FILTER=')) {
        const match = wmsUrl.match(/CQL_FILTER=([^&]*)/);
        if (match) {
          cql = 'CQL_FILTER=' + match[1];
          console.log('[WMS DEBUG] Using service URL CQL filter for GetFeatureInfo:', decodeURIComponent(match[1]));
        }
      }

      // Optionally add FEATURE_COUNT if present in service config
      let featureCount = '';
      if (service.featureCount) {
        featureCount = 'FEATURE_COUNT=' + service.featureCount;
      }
      const params = [
        'SERVICE=WMS',
        'VERSION=' + version,
        'REQUEST=GetFeatureInfo',
        'FORMAT=image/png',
        'TRANSPARENT=true',
        'QUERY_LAYERS=' + encodeURIComponent(queryLayer),
        'LAYERS=' + encodeURIComponent(queryLayer),
        'INFO_FORMAT=application/json',
        cql,
        'STYLES=',
        'TILED=true',
        'buffer=10',
        (isV13 ? 'CRS=' : 'SRS=') + crs,
        'WIDTH=' + width,
        'HEIGHT=' + height,
        'BBOX=' + bbox,
        (isV13 ? 'I=' : 'X=') + x,
        (isV13 ? 'J=' : 'Y=') + y,
        featureCount,
      ].filter(Boolean);

      const finalUrl = wmsUrl.split('?')[0] + '?' + params.join('&');
      if (cqlFilter) {
        console.log('[WMS DEBUG] GetFeatureInfo URL with CQL filter:', finalUrl);
      }
      return finalUrl;
    }

    // Helper: place a popup so it always stays fully inside the visible viewport.
    // Popups use position:fixed, so their left/top are the same screen pixels
    // that wmeSDK.Map.getPixelFromLonLat() returns - no page overflow possible.
    async function positionPopupInViewport(popup, lonLat, offsetX) {
      const MARGIN = 8;
      // The GalliMap viewer owns its own overflow (the panorama must not scroll) and,
      // once the user has dragged it, owns its own position - re-anchoring it on every
      // open would throw away the placement they just chose. Other popups keep the
      // scrolling/clamping behaviour below.
      const isGalliViewer = popup.dataset && popup.dataset.npwInteractive === '1';
      const userPlaced = isGalliViewer && popup.dataset.npwDragged === '1';
      if (!isGalliViewer) {
        // A tall popup scrolls internally instead of growing past the viewport.
        popup.style.maxHeight = Math.max(120, window.innerHeight - MARGIN * 2) + 'px';
        popup.style.overflowY = 'auto';
      }
      // Make it measurable without showing a jump.
      popup.style.display = 'block';
      popup.style.visibility = 'hidden';

      const px = await wmeSDK.Map.getPixelFromLonLat({ lonLat: { lon: lonLat.lon, lat: lonLat.lat } });
      const width = popup.offsetWidth;
      const height = popup.offsetHeight;
      const maxLeft = Math.max(MARGIN, window.innerWidth - width - MARGIN);
      const maxTop = Math.max(MARGIN, window.innerHeight - height - MARGIN);

      // Preferred spot: offset to the right of the click, slightly above it.
      let left = px.x + offsetX;
      let top = px.y - 10;

      // Not enough room on the right -> flip to the left of the click.
      if (left + width + MARGIN > window.innerWidth) {
        left = px.x - width - 10;
      }
      // Not enough room below -> flip above the click, when that fits.
      if (top + height + MARGIN > window.innerHeight) {
        const above = px.y - height - 10;
        if (above >= MARGIN) top = above;
      }

      // Final clamp keeps the popup inside the viewport in every direction.
      // A viewer the user has positioned keeps its own left/top, only clamped so it
      // cannot end up entirely off-screen (e.g. after the window is resized).
      if (userPlaced) {
        const curLeft = parseFloat(popup.style.left);
        const curTop = parseFloat(popup.style.top);
        if (isFinite(curLeft) && isFinite(curTop)) {
          popup.style.left = Math.min(Math.max(curLeft, -width + 40), maxLeft) + 'px';
          popup.style.top = Math.min(Math.max(curTop, 0), maxTop) + 'px';
          popup.style.visibility = 'visible';
          return;
        }
      }
      popup.style.left = Math.min(Math.max(left, MARGIN), maxLeft) + 'px';
      popup.style.top = Math.min(Math.max(top, MARGIN), maxTop) + 'px';
      popup.style.visibility = 'visible';
    }

    /* ------------------------------------------------------------------
       GalliMap 360 viewer overlay
       One Pannellum instance at a time: re-pointing a live instance via loadScene()
       throws when its container was re-parented mid-pan, so a new image always tears
       the old instance down first. destroy() is also what releases the WebGL context.
       ------------------------------------------------------------------ */
    var GALLIMAP_VIEWER_ID = 'npw-gallimap-viewer';
    var GALLIMAP_VIEWER_HOST_ID = 'npw-gallimap-viewer-host';
    var GALLIMAP_VIEWER_STORAGE_KEY = '_wme_nepali_wms_gallimap_viewer';
    var GALLIMAP_VIEWER_MIN_W = 320;
    var GALLIMAP_VIEWER_MIN_H = 240;

    /* ------------------------------------------------------------------
       GalliMap drop-pin
       Places a single movable marker on the map; a click moves it and
       fetches the nearest 360 capture once. Deliberately NOT fetches on
       pointer-move: every getnearestimage call is a metered request on the
       user's own token, and a drag would fire dozens per gesture.
       ------------------------------------------------------------------ */
    var GALLIMAP_PIN_LAYER = 'NP_GalliMap_Pin';
    var GALLIMAP_PIN_STORAGE_KEY = '_wme_nepali_wms_gallimap_pin';
    var GALLIMAP_PIN_ENABLED_KEY = '_wme_nepali_wms_gallimap_pin_on';
    // A classic teardrop pin, inline SVG so it needs no @connect and no external file.
    var GALLIMAP_PIN_ICON =
      'data:image/svg+xml;base64,' +
      btoa(
        '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="36" viewBox="0 0 28 36">' +
          '<path d="M14 0C6.3 0 0 6.3 0 14c0 10.5 14 22 14 22s14-11.5 14-22C28 6.3 21.7 0 14 0z" ' +
          'fill="#e53935" stroke="#fff" stroke-width="2"/>' +
          '<circle cx="14" cy="13.5" r="5" fill="#fff"/></svg>'
      );
    var _galliMapPinLonLat = null;
    var _galliMapPinBuilt = false;

    /** Reads the remembered pin position, or null. */
    function galliMapPinPosition() {
      var saved = npwLoadJson(GALLIMAP_PIN_STORAGE_KEY, null);
      if (saved && isFinite(Number(saved.lon)) && isFinite(Number(saved.lat))) {
        return { lon: Number(saved.lon), lat: Number(saved.lat) };
      }
      return null;
    }

    // Serializes pin layer add/move/remove/visibility calls so startup restore, rapid
    // checkbox flips, and Alt-clicks can never race on Map.addLayer(GALLIMAP_PIN_LAYER).
    var _galliPinOpChain = Promise.resolve();
    function enqueueGalliPinOp(task) {
      _galliPinOpChain = _galliPinOpChain.then(task, task).catch(function (e) {
        console.warn(scriptName + ': GalliMap pin operation failed', e);
      });
      return _galliPinOpChain;
    }

    /** Draws the pin at the given point (or moves the existing one). */
    function galliMapPinSetPosition(lonLat) {
      var nextPoint = { lon: Number(lonLat.lon), lat: Number(lonLat.lat) };
      _galliMapPinLonLat = nextPoint;
      npwSaveJson(GALLIMAP_PIN_STORAGE_KEY, nextPoint);
      return enqueueGalliPinOp(async function () {
        if (!_galliMapPinBuilt) {
          await wmeSDK.Map.addLayer({
            layerName: GALLIMAP_PIN_LAYER,
            zIndexing: true,
            styleRules: [
              {
                style: {
                  externalGraphic: GALLIMAP_PIN_ICON,
                  graphicWidth: 28,
                  graphicHeight: 36,
                  // The pin's tip, not its middle, marks the point.
                  graphicYOffset: -18,
                  graphicOpacity: 1,
                  cursor: 'pointer',
                  title: 'GalliMap 360 lookup point',
                },
              },
            ],
          });
          _galliMapPinBuilt = true;
          wmeSDK.Events.trackLayerEvents({ layerName: GALLIMAP_PIN_LAYER });
        }
        await wmeSDK.Map.removeAllFeaturesFromLayer({ layerName: GALLIMAP_PIN_LAYER });
        await wmeSDK.Map.addFeatureToLayer({
          layerName: GALLIMAP_PIN_LAYER,
          feature: {
            id: 'gallimap-pin',
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [nextPoint.lon, nextPoint.lat] },
            properties: {},
          },
        });
        try {
          await wmeSDK.Map.setLayerZIndex({ layerName: GALLIMAP_PIN_LAYER, zIndex: ZIndexes.popup + 30 });
        } catch (e) {
          // zIndexing not supported for this layer - not fatal.
        }
        // Respect the master layer checkbox on creation, so a pin added while the master
        // switch is off does not appear until that switch is turned on.
        try {
          await wmeSDK.Map.setLayerVisibility({
            layerName: GALLIMAP_PIN_LAYER,
            visibility: !!masterLayerToggleOn && galliMapEnabled(),
          });
        } catch (e) {
          // Layer not present yet - nothing to sync.
        }
      });
    }

    /** Removes the pin layer entirely. */
    function galliMapPinRemove() {
      return enqueueGalliPinOp(async function () {
        if (!_galliMapPinBuilt) return;
        try { wmeSDK.Events.stopLayerEventsTracking({ layerName: GALLIMAP_PIN_LAYER }); } catch (e) { /* never tracked */ }
        try { await wmeSDK.Map.removeLayer({ layerName: GALLIMAP_PIN_LAYER }); } catch (e) { /* already gone */ }
        _galliMapPinBuilt = false;
      });
    }

    // The pin is hidden when either the script's master layer-switcher checkbox is off
    // (like every other layer the script draws) or the GalliMap feature itself is
    // switched off.
    function syncGalliMapPinVisibility() {
      return enqueueGalliPinOp(async function () {
        if (!_galliMapPinBuilt) return;
        try {
          await wmeSDK.Map.setLayerVisibility({
            layerName: GALLIMAP_PIN_LAYER,
            visibility: !!masterLayerToggleOn && galliMapEnabled(),
          });
        } catch (e) {
          // Layer not present yet - nothing to sync.
        }
      });
    }
    // Publish it for syncAllTogglerVisibility, which is declared outside init() and
    // therefore cannot reference this function directly.
    syncGalliMapPinVisibilityHook = syncGalliMapPinVisibility;

    /** The stored point, for re-opening the viewer without a re-placed pin. */
    function galliMapPinCurrent() {
      return _galliMapPinLonLat || galliMapPinPosition();
    }

    var _galliMapViewer = null;    // live Pannellum instance, or null
    var _galliMapViewerUrl = null; // the panorama the instance is showing
    var _pannellumCssInjected = false;

    /** Injects Pannellum's stylesheet once, via GM_addStyle (WME's CSP blocks a <link>). */
    function ensurePannellumStyles() {
      if (_pannellumCssInjected) return;
      _pannellumCssInjected = true;
      try {
        GM_addStyle(GM_getResourceText('pannellumCss'));
      } catch (e) {
        // No @resource block (an older install) - the viewer still works, just unstyled.
        console.warn(scriptName + ': could not inject Pannellum CSS', e);
      }
    }

    function pannellumAvailable() {
      return typeof pannellum !== 'undefined' && pannellum && typeof pannellum.viewer === 'function';
    }

    // WME's CSP forces the shape of this loader:
    //   connect-src 'self' <host allowlist>          <- no data:, no blob:, no gallimap host
    //   img-src     'self' data: https: http: blob:  <- permissive
    // Pannellum does not load the panorama through an <img>: it XHRs the URL and reads the
    // body with FileReader, and XHR is governed by connect-src. So no URL we could hand it
    // would work. Instead the bytes are fetched here with GM_xmlhttpRequest (privileged,
    // outside the page CSP), turned into a blob: URL (img-src permits blob:) and loaded
    // into an <img>; Pannellum receives that already-loaded image via `dynamic` mode and
    // uploads it to the texture directly, with no XHR of its own.
    // Keep ONLY the currently displayed decoded <img> + blob URL in RAM (~30-60 MB RGBA),
    // while compressed JPEG Blobs are cached on disk in IndexedDB 3 (NepaliWMSGisCache /
    // 'panoramas', durability: 'relaxed', capped at 20 entries). Switching or closing the
    // viewer revokes the previous blob URL so RAM stays bounded across long sessions.
    var _galliMapActiveUrl = null;
    var _galliMapActiveImg = null;
    var _galliMapActiveBlobUrl = null;

    function releaseActiveGalliMapImage() {
      if (_galliMapActiveBlobUrl) {
        try {
          URL.revokeObjectURL(_galliMapActiveBlobUrl);
        } catch (e) {
          // ignore
        }
        _galliMapActiveBlobUrl = null;
      }
      _galliMapActiveImg = null;
      _galliMapActiveUrl = null;
    }

    function decodeGalliMapBlob(url, blob, callback) {
      var objectUrl = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () {
        if (_galliMapActiveBlobUrl && _galliMapActiveBlobUrl !== objectUrl) {
          try { URL.revokeObjectURL(_galliMapActiveBlobUrl); } catch (e) { /* ignore */ }
        }
        _galliMapActiveUrl = url;
        _galliMapActiveImg = img;
        _galliMapActiveBlobUrl = objectUrl;
        callback(img, null);
      };
      img.onerror = function () {
        try { URL.revokeObjectURL(objectUrl); } catch (e) { /* ignore */ }
        callback(null, new Error('GalliMap image could not be decoded'));
      };
      img.src = objectUrl; // img-src allows blob:, so this load is not blocked
    }

    // @param {string} url the panorama JPEG URL
    // @param {Function} callback callback(img|null, error|null)
    function loadGalliMapImage(url, callback) {
      if (_galliMapActiveUrl === url && _galliMapActiveImg) {
        callback(_galliMapActiveImg, null);
        return;
      }
      idbCacheGet(PANO_CACHE_STORE, url, PANO_CACHE_TTL_MS).then(function (cached) {
        if (cached && cached.blob instanceof Blob && cached.blob.size > 0) {
          decodeGalliMapBlob(url, cached.blob, callback);
          return;
        }
        GM_xmlhttpRequest({
          method: 'GET',
          url: url,
          responseType: 'arraybuffer',
          timeout: 30000,
          onload: function (response) {
            var data = response.response;
            var isEmpty = !data || (data instanceof ArrayBuffer ? data.byteLength === 0 : data.size === 0);
            if (response.status < 200 || response.status >= 300 || isEmpty) {
              callback(null, new Error('GalliMap image HTTP ' + response.status));
              return;
            }
            var blob = data instanceof Blob ? data : new Blob([data], { type: 'image/jpeg' });
            // Cache compressed JPEG Blob in IndexedDB 3 (relaxed durability, FIFO capped).
            idbCachePut(PANO_CACHE_STORE, { key: url, ts: Date.now(), blob: blob }, PANO_CACHE_MAX_ENTRIES);
            decodeGalliMapBlob(url, blob, callback);
          },
          onerror: function () {
            callback(null, new Error('GalliMap image network error'));
          },
          ontimeout: function () {
            callback(null, new Error('GalliMap image request timeout'));
          },
        });
      });
    }

    /**
     * Opens (or re-clamps) the floating 360 viewer.
     * The panorama is preloaded into an <img> first (via a blob: URL, which img-src
     * allows) and handed to Pannellum in dynamic mode, so Pannellum's own XHR - which
     * WME's connect-src blocks for every scheme - is never attempted.
     * @param {{lon: number, lat: number}} lonLat anchor for the popup
     * @param {string} imageUrl the equirectangular JPEG
     * @param {string} [meta] status line under the viewer
     * @param {number} [initialYaw] starting heading in degrees
     */
    function showGalliMap360Viewer(lonLat, imageUrl, meta, initialYaw) {
      // Already showing this panorama: re-place the popup, no re-fetch.
      if (_galliMapViewerUrl === imageUrl && _galliMapViewer) {
        var liveMeta = document.getElementById(GALLIMAP_VIEWER_ID + '-meta');
        if (liveMeta) liveMeta.textContent = meta || '';
        var livePopup = document.getElementById(GALLIMAP_VIEWER_ID);
        if (livePopup) positionPopupInViewport(livePopup, lonLat, 10);
        return;
      }
      loadGalliMapImage(imageUrl, function (img, err) {
        if (!img) {
          console.warn(scriptName + ': could not fetch the GalliMap panorama', err);
          var failedPopup = ensureGalliMapViewerPopup();
          if (failedPopup) {
            failedPopup.textContent = 'Could not load the 360 image (' + (err && err.message ? err.message : err) + ').';
            failedPopup.style.color = '#c62828';
            failedPopup.style.padding = '10px';
            positionPopupInViewport(failedPopup, lonLat, 10);
          }
          return;
        }
        renderGalliMapPanorama(lonLat, imageUrl, img, meta, initialYaw);
      });
    }

    /** Creates the viewer popup shell if absent and returns it. */
    function ensureGalliMapViewerPopup() {
      var popup = document.getElementById(GALLIMAP_VIEWER_ID);
      if (popup) return popup;
      popup = document.createElement('div');
      popup.id = GALLIMAP_VIEWER_ID;
      popup.style.position = 'fixed';
      popup.style.zIndex = 9999;
      // WME CSS variables keep the overlay readable in both light and dark themes.
      popup.style.background = 'var(--background_default, #fff)';
      popup.style.color = 'var(--content_default, #333)';
      popup.style.border = '2px solid var(--hairline, #999)';
      popup.style.borderRadius = '8px';
      popup.style.boxShadow = '0 2px 8px rgba(0,0,0,0.3)';
      popup.style.padding = '6px';
      // Restore the last size the user chose, so the box does not reset every open.
      var saved = npwLoadJson(GALLIMAP_VIEWER_STORAGE_KEY, null) || {};
      // border-box so style.width equals offsetWidth: the resize handler reads
      // offsetWidth and writes style.width, and with content-box those two disagree
      // by the border+padding on every gesture, drifting the box each time.
      popup.style.boxSizing = 'border-box';
      popup.style.width = (Number(saved.width) > 0 ? Number(saved.width) : 480) + 'px';
      popup.dataset.npwHeight = String(Number(saved.height) > 0 ? Number(saved.height) : 280);
      popup.style.minWidth = GALLIMAP_VIEWER_MIN_W + 'px';
      popup.style.minHeight = GALLIMAP_VIEWER_MIN_H + 'px';
      popup.style.maxWidth = '95vw';
      popup.style.maxHeight = '95vh';
      popup.style.pointerEvents = 'auto';
      popup.style.fontSize = '11px';
      popup.style.fontFamily = 'inherit';
      // The popup itself must not scroll (the panorama must fill it); the meta line
      // has its own wrapping instead.
      popup.style.overflow = 'hidden';
      // Marks the popup as the GalliMap viewer for positionPopupInViewport: it opts out
      // of the shared popups' overflow/max-height, and once dragged it keeps its own
      // position instead of being re-anchored on every open.
      popup.dataset.npwInteractive = '1';
      document.body.appendChild(popup);
      return popup;
    }

    /**
     * Persists the viewer geometry. Only width/height are stored - position is
     * re-derived from the anchor each open unless the user has dragged it.
     */
    function saveGalliMapViewerSize() {
      var popup = document.getElementById(GALLIMAP_VIEWER_ID);
      if (!popup) return;
      npwSaveJson(GALLIMAP_VIEWER_STORAGE_KEY, {
        width: Math.round(popup.offsetWidth),
        height: Math.round(Number(popup.dataset.npwHeight) || 280),
      });
    }

    /**
     * Ensures the resize grip exists. Separate from the event wiring because the grip is
     * a DOM child of the popup, and renderGalliMapPanorama replaces the popup's innerHTML
     * whenever a different panorama is drawn - which deletes the grip. Re-adding it here
     * on every render is what keeps the box resizable after the first image.
     */
    function ensureGalliMapResizeGrip(popup) {
      if (popup.querySelector(':scope > .npw-gallimap-resize')) return;
      var grip = document.createElement('div');
      grip.className = 'npw-gallimap-resize';
      grip.title = 'Drag to resize';
      grip.style.position = 'absolute';
      grip.style.right = '0';
      grip.style.bottom = '0';
      grip.style.width = '16px';
      grip.style.height = '16px';
      grip.style.cursor = 'nwse-resize';
      grip.style.zIndex = '3';
      // Two diagonal strokes drawn with a CSS gradient - no image, no CSP concern.
      grip.style.background =
        'linear-gradient(135deg, transparent 0 45%, var(--hairline,#999) 45% 55%, transparent 55%),' +
        'linear-gradient(135deg, transparent 0 70%, var(--hairline,#999) 70% 80%, transparent 80%)';
      grip.addEventListener('pointerdown', function (evt) {
        if (evt.button !== 0) return;
        evt.preventDefault();
        evt.stopPropagation();
        var startX = evt.clientX;
        var startY = evt.clientY;
        var startW = popup.offsetWidth;
        var startH = Number(popup.dataset.npwHeight) || 280;

        function onMove(e) {
          var w = startW + (e.clientX - startX);
          var h = startH + (e.clientY - startY);
          w = Math.max(GALLIMAP_VIEWER_MIN_W, Math.min(w, window.innerWidth * 0.95));
          h = Math.max(GALLIMAP_VIEWER_MIN_H, Math.min(h, window.innerHeight * 0.95 - 60));
          popup.style.width = Math.round(w) + 'px';
          popup.dataset.npwHeight = String(Math.round(h));
          applyGalliMapViewerHeight(popup);
          resizeGalliMapViewerCanvas();
        }
        function onUp() {
          document.removeEventListener('pointermove', onMove);
          document.removeEventListener('pointerup', onUp);
          saveGalliMapViewerSize();
          resizeGalliMapViewerCanvas();
        }
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
      });
      popup.appendChild(grip);
    }

    /**
     * Wires dragging (by the title bar) and ensures the resize grip exists.
     * Both use pointer events with a document-level move/up pair, so the pointer may leave
     * the popup mid-gesture without the drag sticking.
     * Pannellum keeps its own mouse handling on the panorama, so the drag handle is
     * deliberately the header only; resizing re-measures the canvas afterwards.
     *
     * The header and grip are both recreated by popup.innerHTML on every new panorama, so
     * they must be re-established on EVERY call. Anything inside that innerHTML needs its
     * wiring guarded on the ELEMENT (see ensureGalliMapHeaderDrag), never on the popup -
     * a popup-level guard stops re-wiring from the second render onwards.
     */
    function makeGalliMapViewerInteractive(popup, header) {
      ensureGalliMapResizeGrip(popup);
      ensureGalliMapHeaderDrag(popup, header);
    }

    /**
     * Attaches the drag handler to a header element, once per element. A new header is
     * built for each panorama, so this runs again for each - but never twice for the
     * same node.
     */
    function ensureGalliMapHeaderDrag(popup, header) {
      if (!header || header.dataset.npwDragWired === '1') return;
      header.dataset.npwDragWired = '1';

      header.style.cursor = 'move';
      header.style.userSelect = 'none';
      header.addEventListener('pointerdown', function (evt) {
        // Ignore the close button, which lives inside the header.
        if (evt.target && evt.target.id === GALLIMAP_VIEWER_ID + '-close') return;
        if (evt.button !== 0) return;
        evt.preventDefault();
        var startX = evt.clientX;
        var startY = evt.clientY;
        // Read the LIVE position, not offsetLeft: a previous open may have positioned the
        // popup with inline left/top that offsetLeft does not reflect after a re-render.
        var startLeft = parseFloat(popup.style.left);
        var startTop = parseFloat(popup.style.top);
        if (!isFinite(startLeft)) startLeft = popup.offsetLeft;
        if (!isFinite(startTop)) startTop = popup.offsetTop;
        popup.dataset.npwDragged = '1';

        function onMove(e) {
          var left = startLeft + (e.clientX - startX);
          var top = startTop + (e.clientY - startY);
          // Keep at least a corner on screen so it can never be dragged away.
          var maxLeft = window.innerWidth - 40;
          var maxTop = window.innerHeight - 30;
          popup.style.left = Math.min(Math.max(left, -popup.offsetWidth + 40), maxLeft) + 'px';
          popup.style.top = Math.min(Math.max(top, 0), maxTop) + 'px';
        }
        function onUp() {
          document.removeEventListener('pointermove', onMove);
          document.removeEventListener('pointerup', onUp);
        }
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
      });
    }

    /** Applies the stored target height to the panorama host (popup height minus chrome). */
    function applyGalliMapViewerHeight(popup) {
      var host = document.getElementById(GALLIMAP_VIEWER_HOST_ID);
      if (!host) return;
      var total = Number(popup.dataset.npwHeight) || 280;
      // Chrome = header (~18px) + meta line (~16px) + padding/border (~16px).
      var chrome = 50;
      host.style.height = Math.max(120, total - chrome) + 'px';
    }

    /** Asks Pannellum to re-measure after a resize, if an instance is live. */
    function resizeGalliMapViewerCanvas() {
      if (_galliMapViewer && typeof _galliMapViewer.resize === 'function') {
        try {
          _galliMapViewer.resize();
        } catch (e) {
          // Not fatal - the next user interaction redraws anyway.
        }
      }
    }

    /**
     * Draws the panorama from an already-loaded image.
     * @param {{lon: number, lat: number}} lonLat anchor for the popup
     * @param {string} imageUrl the ORIGINAL panorama URL (cache key / identity)
     * @param {HTMLImageElement} img the preloaded panorama image
     * @param {string} [meta] status line under the viewer
     * @param {number} [initialYaw] starting heading in degrees
     */
    function renderGalliMapPanorama(lonLat, imageUrl, img, meta, initialYaw) {
      var popup = ensureGalliMapViewerPopup();

      // Same image already on screen: leave the instance alone, just re-place the popup.
      if (_galliMapViewerUrl === imageUrl && _galliMapViewer) {
        var sameMeta = document.getElementById(GALLIMAP_VIEWER_ID + '-meta');
        if (sameMeta) sameMeta.textContent = meta || '';
        popup.style.display = 'block';
        positionPopupInViewport(popup, lonLat, 10);
        return;
      }

      // Pannellum unavailable: fall back to a plain <img> rather than a black box.
      if (!pannellumAvailable()) {
        popup.innerHTML =
          '<a href="#" id="' + GALLIMAP_VIEWER_ID + '-close" ' +
            'style="position:absolute;top:0;right:6px;font-size:20px;text-decoration:none;color:#c62828;z-index:3;">&times;</a>' +
          '<div id="' + GALLIMAP_VIEWER_ID + '-header" ' +
            'style="font-weight:600;margin:0 0 4px;padding-right:20px;">GalliMap Street View</div>' +
          '<div style="overflow:auto;">' +
            '<img id="' + GALLIMAP_VIEWER_ID + '-img" alt="GalliMap street view" ' +
              'style="display:block;width:100%;height:auto;border-radius:4px;background:#000;">' +
          '</div>';
        // Assign .src rather than interpolating into innerHTML, so a hostile URL
        // cannot escape the attribute. img.src is the blob: URL created from the
        // privileged fetch, not the raw GalliMap host (which the CSP blocks).
        document.getElementById(GALLIMAP_VIEWER_ID + '-img').src = img.src;
        document.getElementById(GALLIMAP_VIEWER_ID + '-close').onclick = function (e) {
          e.preventDefault();
          popup.style.display = 'none';
        };
        makeGalliMapViewerInteractive(popup, document.getElementById(GALLIMAP_VIEWER_ID + '-header'));
        _galliMapViewerUrl = imageUrl;
        positionPopupInViewport(popup, lonLat, 10);
        return;
      }

      ensurePannellumStyles();

      // Release the previous WebGL context before its container is replaced.
      if (_galliMapViewer) {
        try {
          _galliMapViewer.destroy();
        } catch (e) {
          // already gone
        }
        _galliMapViewer = null;
      }
      _galliMapViewerUrl = null;

      popup.innerHTML =
        '<a href="#" id="' + GALLIMAP_VIEWER_ID + '-close" ' +
          'style="position:absolute;top:0;right:6px;font-size:20px;text-decoration:none;color:#c62828;z-index:3;">&times;</a>' +
        '<div id="' + GALLIMAP_VIEWER_ID + '-header" ' +
          'style="font-weight:600;margin:0 0 4px;padding-right:20px;">GalliMap 360&deg; Street View ' +
          '<span style="font-weight:400;font-size:10px;opacity:0.7;">(drag header to move &middot; corner to resize)</span></div>' +
        '<div id="' + GALLIMAP_VIEWER_HOST_ID + '" ' +
          'style="display:block;width:100%;border-radius:4px;background:#000;overflow:hidden;"></div>' +
        '<div id="' + GALLIMAP_VIEWER_ID + '-meta" ' +
          'style="margin-top:4px;font-size:10px;color:var(--content_p2,#666);">' + (meta || '') + '</div>';

      document.getElementById(GALLIMAP_VIEWER_ID + '-close').onclick = function (e) {
        e.preventDefault();
        popup.style.display = 'none';
      };

      // Size the panorama host from the remembered height before Pannellum measures it -
      // the renderer reads the container's clientHeight when it initialises.
      applyGalliMapViewerHeight(popup);
      makeGalliMapViewerInteractive(popup, document.getElementById(GALLIMAP_VIEWER_ID + '-header'));

      // Pannellum samples the container's clientWidth/clientHeight when it builds the
      // renderer, so the popup must be visible and laid out first. The host has just been
      // created by the innerHTML above, and the popup may still be display:none from a
      // previous close - measuring a zero-sized box yields a blank canvas.
      popup.style.display = 'block';
      var host = document.getElementById(GALLIMAP_VIEWER_HOST_ID);
      void (host && host.offsetWidth);
      void (host && host.offsetHeight);

      try {
        _galliMapViewer = pannellum.viewer(GALLIMAP_VIEWER_HOST_ID, {
          type: 'equirectangular',
          // Both flags are required. Pannellum starts its renderer only via
          // `b.dynamic && Ma && (P=b.panorama, pa())`, where Ma is dynamicUpdate; with
          // `dynamic` alone the built-in XHR is correctly skipped but the renderer never
          // starts, so the load handler never fires and the loading box never clears.
          dynamic: true,
          dynamicUpdate: true,
          panorama: img,
          autoLoad: true,
          compass: true,
          showControls: true,
          // Fullscreening inside WME's sidebar is a trap - leave the control out.
          showFullscreenCtrl: false,
          hfov: 100,
          minHfov: 50,
          maxHfov: 120,
          yaw: typeof initialYaw === 'number' ? initialYaw : 0,
          pitch: 0,
          backgroundColor: [0, 0, 0],
        });
        _galliMapViewerUrl = imageUrl;
      } catch (e) {
        console.error(scriptName + ': Pannellum could not render the panorama', e);
        // A bad JPEG or a WebGL init failure - leave a readable message, not a dead box.
        var failedHost = document.getElementById(GALLIMAP_VIEWER_HOST_ID);
        if (failedHost) {
          failedHost.style.display = 'flex';
          failedHost.style.alignItems = 'center';
          failedHost.style.justifyContent = 'center';
          failedHost.textContent = 'Could not render the 360 image (' + (e.message || e) + ').';
          failedHost.style.color = '#ff8080';
        }
      }

      positionPopupInViewport(popup, lonLat, 10);
    }

    /** Hides the viewer and releases its WebGL context and active decoded panorama bitmap. */
    function hideGalliMap360Viewer() {
      var popup = document.getElementById(GALLIMAP_VIEWER_ID);
      if (popup) popup.style.display = 'none';
      if (_galliMapViewer) {
        try {
          _galliMapViewer.destroy();
        } catch (e) {
          // already gone
        }
        _galliMapViewer = null;
        _galliMapViewerUrl = null;
      }
      releaseActiveGalliMapImage();
    }

    // Looks up the capture nearest `point` and shows it. The panorama is anchored at
    // the CAPTURE, not the requested point - the two can be up to the threshold apart,
    // so anchoring on the request would put the viewer where the photo is not from.
    function galliMapShowAt(point, statusEl) {
      // Single choke point for all three lookup paths (pin click, Alt/double-click, the
      // "Show at map centre" button), so the master switch is enforced here rather than
      // in each caller.
      if (!galliMapEnabled()) {
        if (statusEl) statusEl.textContent = 'GalliMap 360 is switched off.';
        return;
      }
      if (!galliMapToken()) {
        if (statusEl) statusEl.textContent = 'Paste a GalliMap access token first.';
        galliMapToast('warning', 'Paste a GalliMap access token in the GalliMap 360 card first.');
        return;
      }
      if (statusEl) statusEl.textContent = 'Looking for the nearest 360 image\u2026';
      galliMapNearestImage(point.lon, point.lat)
        .then(function (payload) {
          var picked = galliMapPickImage(payload);
          if (!picked.ok) {
            var why = picked.message || 'no 360 image within ' + galliMapRadius() + ' m';
            if (statusEl) statusEl.textContent = 'Not found: ' + why;
            galliMapToast('info', 'No 360 image here: ' + why);
            return;
          }

          var anchor = picked.capture || point;
          var metaParts = [];
          if (picked.image) metaParts.push(picked.image);
          if (picked.distance !== null) metaParts.push(Math.round(picked.distance) + ' m away');
          metaParts.push('captured at ' + anchor.lat.toFixed(5) + ', ' + anchor.lon.toFixed(5));

          // No heading is published in the envelope, so the viewer opens facing the
          // image's own equirectangular north (yaw 0); the compass control spins from there.
          showGalliMap360Viewer(anchor, picked.url, metaParts.join(' \u2014 '), 0);
          if (statusEl) statusEl.textContent = 'Showing ' + (picked.image || 'the nearest 360 image') + '.';
        })
        .catch(function (e) {
          // The text is built once, in galliMapStatusMessage(). Do not re-interpret the
          // status here: a 404 is a rejected request (bad URL or token), never an empty
          // area.
          var failText = 'Could not load: ' + (e.message || e);
          if (statusEl) statusEl.textContent = failText;
          galliMapToast('error', failText, 8000);
          console.warn(scriptName + ': GalliMap lookup failed', e);
        });
    }

    // Helper: show popup at pixel position with content (custom HTML popup)
    function showWMSPopupAtPixel(lonLat, html) {
      let popup = document.getElementById('wms-info-popup');
      if (!popup) {
        popup = document.createElement('div');
        popup.id = 'wms-info-popup';
        popup.style.position = 'fixed';
        popup.style.zIndex = 9999;
        // WME CSS variables keep the popup readable in both light and dark themes.
        popup.style.background = 'var(--background_default, #fff)';
        popup.style.color = 'var(--content_default, #333)';
        popup.style.border = '2px solid var(--hairline, #999)';
        popup.style.borderRadius = '8px';
        popup.style.boxShadow = '0 2px 8px rgba(0,0,0,0.3)';
        popup.style.padding = '10px 14px 10px 10px';
        popup.style.minWidth = '220px';
        popup.style.maxWidth = '350px';
        popup.style.pointerEvents = 'auto';
        popup.style.fontSize = '11px';
        popup.style.fontFamily = 'inherit';
        popup.style.display = 'block';
        popup.innerHTML = '';
        document.body.appendChild(popup);
      }
      // Add close button and table styling
      popup.innerHTML = `
        <a href="#" id="wms-info-popup-close" style="position:absolute;top:2px;right:4px;font-size:20px;text-decoration:none;color: #ff0000;">&times;</a>
        <style>
          #wms-info-popup table { border-collapse: collapse; width: 100%; margin-top: 8px; font-size: 11px; }
          #wms-info-popup th, #wms-info-popup td { border: 1px solid var(--hairline, #ccc); padding: 2px 6px; text-align: left; font-size: 11px; }
          #wms-info-popup th { background: rgba(128, 128, 128, 0.18); font-weight: bold; font-size: 11px; }
          #wms-info-popup tr.alert-success th { background: #8BC34A; color: #1b1b1b; font-weight: 700; text-align: center; font-size: 11px; }
        </style>
        ${html}
      `;
      // Keep the popup fully inside the visible viewport, clamped on all sides.
      positionPopupInViewport(popup, lonLat, 10);
      // Close handler
      document.getElementById('wms-info-popup-close').onclick = function (e) {
        e.preventDefault();
        popup.style.display = 'none';
      };
    }

    // Helper: format feature info for popup based on type
    function formatFeatureInfo(type, feature) {
      // Define field sets and titles for each type
      const configs = {
        SSRN: {
          title: (feature) => feature.layerName || 'Strategic Road Network',
          fields: [
            ['road_code', 'Road Code'],
            ['link_name', 'Link Name'],
            ['road_name', 'Road Name'],
            ['from_ch', 'From chainage'],
            ['to_ch', 'To chainage'],
            ['pave_type', 'Pavement type'],
            ['last_resurface', 'Last Resurface Year'],
            ['pave_width', 'Pave Width'],
            ['dyear', 'Year'],
            ['add_date', 'Added'],
          ],
        },
        ROW: {
          title: (feature) => feature.layerName || 'ROW NH Links',
          fields: [
            ['road_refno', 'Road Code'],
            ['link_name', 'Link Name'],
            ['road_name', 'Road Name'],
            ['link_from', 'From chainage'],
            ['link_to', 'To chainage'],
            ['dyear', 'Year'],
            ['add_date', 'Added'],
          ],
        },
        BSM: {
          title: (feature) => feature.layerName || 'BSM Province Road Info',
          fields: [
            ['road_code', 'Road Code'],
            ['road_class', 'Road Class'],
            ['road_name', 'Road Name'],
            ['pcode', 'Province'],
            ['start_ch', 'From chainage'],
            ['end_ch', 'To chainage'],
            ['dyear', 'Year'],
            ['add_date', 'Added'],
          ],
        },
        EDUCATION: {
          title: (feature) => feature.layerName || 'Education Facilities',
          fields: [
            ['name', 'School Name'],
            ['loc_bodies', 'Mun Name'],
            ['district', 'District'],
          ],
        },
        HEALTH: {
          title: (feature) => feature.layerName || 'Health Facilities',
          fields: [
            ['hf_name', 'Name'],
            ['category', 'Category'],
            ['loc_bodies', 'Mun Name'],
            ['ward', 'Ward'],
            ['district', 'District'],
            ['province', 'Province'],
          ],
        },
        GEO_HEALTH: {
          title: (feature) => feature.layerName || 'Health Facilities',
          fields: [
            ['health_fac', 'Name'],
            ['Categorise', 'Category'],
            ['status_lev', 'Status Level'],
            ['local_gove', 'Mun Name'],
            ['District', 'District'],
            ['Province', 'Province'],
          ],
        },
        GEO_POLICE: {
          title: (feature) => feature.layerName || 'Police Units',
          fields: [
            ['EngName', 'Name'],
            ['Nepali_Nam', 'Nep Name'],
            ['dis', 'District'],
            ['Provinces', 'Province'],
          ],
        },
        GEO_PROVINCE: {
          title: (feature) => feature.layerName || 'Province Borders',
          fields: [
            ['Name_E', 'Name'],
            ['Name', 'Name'],
          ],
        },
        GEO_DISTRICT: {
          title: (feature) => feature.layerName || 'District Borders',
          fields: [
            ['FIRST_DIST', 'District'],
            ['PNAME', 'Province'],
          ],
        },
        GEO_MUNICIPALITY: {
          title: (feature) => feature.layerName || 'Municipality Borders',
          fields: [
            ['gapa_napa', 'Mun Name'],
            ['type_gn', 'Type'],
            ['district', 'District'],
            ['province', 'Province'],
          ],
        },
        GEO_WARD: {
          title: (feature) => feature.layerName || 'Ward Borders',
          fields: [
            ['new_ward_n', 'Ward No'],
            ['gapa_napa', 'Mun Name'],
            ['type_gn', 'Type'],
            ['district', 'District'],
            ['province', 'Province'],
          ],
        },
        RIVER: {
          title: (feature) => feature.layerName || 'River Features',
          fields: [['riv_name', 'Name']],
        },
        PALIKA: {
          title: (feature) => feature.layerName || 'Palika Centre',
          fields: [
            ['loc_bod', 'Name Eng'],
            ['dist_name', 'District Eng'],
            ['province', 'Province'],
            ['palika_nep', 'Palika NP'],
            ['dist_nep', 'District NP'],
          ],
        },
        WARD: {
          title: (feature) => feature.layerName || 'Ward Centre',
          fields: [
            ['pcode', 'Province'],
            ['loc_name', 'Name'],
            ['type_gn', 'Type'],
            ['ward_no', 'Ward No'],
          ],
        },
        TOURIST: {
          title: (feature) => feature.layerName || 'Tourist Attraction',
          fields: [
            ['pcode', 'Province'],
            ['name', 'Name'],
            ['district', 'District'],
          ],
        },
        CUSTOMS: {
          title: (feature) => feature.layerName || 'Customs Office',
          fields: [
            ['pcode', 'Province'],
            ['name', 'Name'],
            ['district', 'District'],
          ],
        },
        BRIDGE: {
          title: (feature) => feature.layerName || 'Bridge',
          fields: [
            ['pcode', 'Province'],
            [['name', 'bridge_name'], 'Bridge Name'], // Array of fallback field names
            [['bridge_id', 'bridge_no', 'new_bridge_no'], 'Bridge ID'], // Array of fallback field names
            ['bridge_length', 'Bridge Length'],
            [['river', 'river_name'], 'River'], // Array of fallback field names
            ['road', 'Road Name'], // Array of fallback field names
            ['district', 'District'],
            ['updated_date', 'Updated Date'],
          ],
        },
        MUN_ROAD: {
          title: (feature) => feature.layerName || 'Municipality Road',
          fields: [
            ['r_code', 'Road Code'],
            ['r_name', 'Name'],
            ['r_type', 'Road Type'],
            ['r_width', 'Road Width'],
          ],
        },
        METRIC_HNS: {
          title: (feature) => feature.layerName || 'Metric House Numbers',
          fields: [
            ['hh_number', 'House Number'],
            ['road_name', 'Road Name'],
            // ['road_code', 'Road Code'],
            ['ward_no', 'Ward No'],
            ['hh_nameplate_status', 'Number Plate Status'],
            [['lat', 'lon'], 'Coordinates', 'combine'],
            ['sur_date', 'Survey Date'],
            ['hh_link', 'More Info'],
            ['photo1_path', null],
          ],
        },
      };

      const config = configs[type];
      if (!config) return '<div>No info available</div>';

      // Always use user-friendly display name if present
      let layerTitle = feature.layerName; // || (typeof config.title === 'function' ? config.title(feature) : config.title);

      let html = '<table class="link-table"><tbody>';
      html += `<tr class="alert-success text-center"><th colspan="2">${escapeHtml(layerTitle)}</th></tr>`;
      for (const [key, label, mode] of config.fields) {
        let value = '';
        if (Array.isArray(key)) {
          if (mode === 'combine') {
            // Combine all non-empty values (e.g. lat + lon)
            value = key.map(k => feature.properties[k]).filter(Boolean).join(', ');
          } else {
            // Fallback: use first non-empty value
            for (const fallbackKey of key) {
              if (feature.properties[fallbackKey]) {
                value = feature.properties[fallbackKey];
                break;
              }
            }
          }
        } else {
          // Single field name
          value = feature.properties[key] || '';
        }
        if (label === null) {
          // Render as photo (value is a relative path appended to the base URL)
          if (value) {
            const safePhotoUrl = escapeHtml('https://hncdsg2.softavi.com/uploads/' + encodeURI(String(value).replace(/^\/+/, '')));
            html += `<tr><td colspan="2" style="text-align:center;padding:4px 0;"><img src="${safePhotoUrl}" style="max-width:100%;border-radius:4px;" onerror="this.style.display='none'"></td></tr>`;
          }
        } else {
          html += `<tr><td>${escapeHtml(label)}: </td><td>${escapeHtml(value)}</td></tr>`;
        }
      }
      html += '</tbody></table>';
      return '<div id="popup-content">' + html + '</div>';
    }

    // Map click handler
    wmeSDK.Events.on({ eventName: 'wme-map-mouse-click', eventHandler: async function (evt) {
      // Alt-click belongs to the GalliMap 360 lookup (see the GalliMap card); skip the WMS
      // GetFeatureInfo popup so the two do not both open on one gesture.
      var nativeClick = window.__npwLastMapMouseEvent || null;
      if (nativeClick && nativeClick.altKey) return;
      console.log('[WMS] Map clicked at', { viewportX: evt.viewportX, viewportY: evt.viewportY }, { lat: evt.lat, lon: evt.lon });
      const visibleLayers = getAllVisibleWMSLayerInfo();
      if (!visibleLayers.length) {
        console.log('[WMS] No supported WMS layer visible for popup.');
        return;
      }
      let responses = 0;
      let foundFeatures = [];
      let total = visibleLayers.length;
      const finishRequest = function () {
        responses++;
        if (responses === total && foundFeatures.length > 0) {
          // Show all found features in one popup at the click location
          let html = foundFeatures.map((f) => f.info.formatFn(f.feature)).join('<hr style="margin:6px 0;">');
          showWMSPopupAtPixel({ lon: evt.lon, lat: evt.lat }, html);
          console.log('[WMS] Popup shown for features:', foundFeatures);
        }
      };
      for (const info of visibleLayers) {
        const url = await buildGetFeatureInfoUrl(info.service, info.queryLayer, evt, info.cqlFilter, info.layer);
        console.log(`[WMS] GetFeatureInfo URL for ${info.key}:`, url);
        GM_xmlhttpRequest({
          method: 'GET',
          url: url,
          headers: { Accept: 'application/json' },
          timeout: 15000,
          onload: function (response) {
            try {
              const data = JSON.parse(response.responseText);
              console.log(`[WMS] GetFeatureInfo response for ${info.key}:`, data);
              if (data.features && data.features.length > 0) {
                // For combined layers, deduplicate identical entries without collapsing distinct
                // features on layers whose schema does not carry name/hf_name/riv_name.
                const uniqueFeatures = [];
                const seenKeys = new Set();

                data.features.forEach(function (feature, idx) {
                  const p = feature.properties || {};
                  const dedupKey =
                    feature.id ||
                    p.name ||
                    p.hf_name ||
                    p.riv_name ||
                    p.road_code ||
                    p.road_name ||
                    p.bridge_id ||
                    p.bridge_no ||
                    p.new_bridge_no ||
                    p.bridge_name ||
                    p.hh_number ||
                    p.EngName ||
                    p.health_fac ||
                    p.loc_bod ||
                    p.loc_name ||
                    (p.gapa_napa ? p.gapa_napa + '_' + (p.new_ward_n || '') : '') ||
                    ('feature_' + idx);

                  if (!seenKeys.has(dedupKey)) {
                    seenKeys.add(dedupKey);
                    feature.layerName = info.displayName;
                    uniqueFeatures.push({ info, feature });
                  }
                });

                // Add all unique features to the foundFeatures array
                foundFeatures.push(...uniqueFeatures);
              }
            } catch (e) {
              console.error(`[WMS] Error parsing GetFeatureInfo response for ${info.key}:`, e);
            }
            finishRequest();
          },
          onerror: function (err) {
            console.error(`[WMS] GetFeatureInfo request failed for ${info.key}:`, err);
            finishRequest();
          },
          ontimeout: function () {
            console.warn(`[WMS] GetFeatureInfo request timed out for ${info.key}`);
            finishRequest();
          },
        });
      }
    }});
    /*end of pop up code*/

    /* ------------------------------------------------------------------
       Street View integration (SDK)
       Replaces the MutationObserver that watched the .street-view-control CSS class.
       The Google StreetView overlay is added while Street View is in use and removed
       when it closes - unless the user enabled that layer themselves from the layer
       switcher, in which case the layer is left fully under their control.
       ------------------------------------------------------------------ */
    var streetViewToggler = WMSLayerTogglers.xyz_google_streetview;
    var GSVlayer = streetViewToggler.layerArray[0].layer;
    var streetViewButtonActive = false; // pegman being dragged / peek mode
    var streetViewPanelVisible = false; // street view pane open
    var streetViewOverlayOn = false;

    function isGSVLayerCheckedByUser() {
      // The Google StreetView layer is owned by the user as soon as its checkbox
      // in the script's sidebar tab is ticked.
      return !!streetViewToggler.tabChecked;
    }

    function setStreetViewOverlay(active) {
      if (isGSVLayerCheckedByUser()) return; // user owns this layer
      var isOnMap = W.map.getLayers().indexOf(GSVlayer) !== -1;
      if (active) {
        if (!isOnMap) W.map.addLayer(GSVlayer);
        GSVlayer.setVisibility(true);
      } else {
        GSVlayer.setVisibility(false);
        // Detach only when the layer is really on the map (see applyLayerTogglerVisibility).
        if (!isOnMap) return;
        try {
          W.map.removeLayer(GSVlayer);
        } catch (e) {
          // The <div> was already detached - the overlay is hidden either way.
        }
      }
    }

    function updateStreetViewOverlay() {
      var active = streetViewButtonActive || streetViewPanelVisible;
      if (active === streetViewOverlayOn) return;
      streetViewOverlayOn = active;
      setStreetViewOverlay(active);
    }

    wmeSDK.Events.on({
      eventName: 'wme-street-view-button-activated',
      eventHandler: function () {
        streetViewButtonActive = true;
        updateStreetViewOverlay();
      },
    });
    wmeSDK.Events.on({
      eventName: 'wme-street-view-button-deactivated',
      eventHandler: function () {
        streetViewButtonActive = false;
        updateStreetViewOverlay();
      },
    });
    wmeSDK.Events.on({
      eventName: 'wme-street-view-panel-visibility-changed',
      eventHandler: function (evt) {
        streetViewPanelVisible = !!(evt && evt.isVisible);
        updateStreetViewOverlay();
      },
    });
    // Pick up a Street View pane that is already open when the script loads.
    try {
      streetViewPanelVisible = wmeSDK.StreetView?.isActive
        ? await wmeSDK.StreetView.isActive()
        : await wmeSDK.Map.isStreetViewActive();
      updateStreetViewOverlay();
    } catch (e) {
      // SDK not ready - the events above will drive it from here on.
    }

    /* ------------------------------------------------------------------
       WMS layer shift: state + conversion helpers

       The pad moves the REQUESTED BBOX, so the drawn content travels the other way.
       `wmsLayerOffsets` therefore holds bbox offsets in the map's own units, while
       everything saved or configured holds metres of CONTENT movement. The two
       converters below are the only place that sign is written down.
       ------------------------------------------------------------------ */
    var wmsLayerOffsets = {}; // layer name -> { x, y } bbox offset (map projection units)
    var wmsLayerOriginalOffsets = {};
    var wmsLayerPresetOffsets = {}; // layer name -> its built-in default offset

    // Metres per degree at the current map centre - only needed for the (unusual)
    // case of a map that is itself in EPSG:4326.
    function wmsMetersPerDegree() {
      var centerLat = getMapCenterLat();
      return {
        lon: (40075000 * Math.cos((centerLat * Math.PI) / 180)) / 360,
        lat: 111320,
      };
    }

    function wmsMapIs4326() {
      try {
        var proj = W.map.getProjectionObject();
        return !!(proj && proj.projCode === 'EPSG:4326');
      } catch (e) {
        return false;
      }
    }

    // Desired content movement (metres) -> the bbox offset getURL needs.
    function wmsOffsetFromContentMeters(east, north) {
      if (wmsMapIs4326()) {
        var per = wmsMetersPerDegree();
        return { x: -east / per.lon, y: -north / per.lat };
      }
      return { x: -east, y: -north };
    }

    // The inverse, used for saving and for describing an offset to the user.
    function wmsContentMetersFromOffset(offset) {
      if (!offset) return { east: 0, north: 0 };
      if (wmsMapIs4326()) {
        var per = wmsMetersPerDegree();
        return { east: -offset.x * per.lon, north: -offset.y * per.lat };
      }
      return { east: -offset.x, north: -offset.y };
    }

    function wmsSameOffset(a, b) {
      return !!a && !!b && a.x === b.x && a.y === b.y;
    }

    // Human-readable form of an offset, e.g. "260 m W, 20 m N" (or "none").
    function formatShiftMetersValue(val) {
      var abs = Math.abs(val || 0);
      if (abs < 0.05) return '';
      var rounded = Math.round(abs * 10) / 10;
      return String(rounded);
    }

    function formatShiftPairMeters(east, north) {
      var parts = [];
      var eStr = formatShiftMetersValue(east);
      var nStr = formatShiftMetersValue(north);
      if (eStr) parts.push(eStr + ' m ' + (east > 0 ? 'E' : 'W'));
      if (nStr) parts.push(nStr + ' m ' + (north > 0 ? 'N' : 'S'));
      return parts.length ? parts.join(', ') : 'none';
    }

    function describeWmsOffset(offset) {
      var meters = wmsContentMetersFromOffset(offset);
      return formatShiftPairMeters(meters.east, meters.north);
    }

    // A GeoJSON layer's offset is stored in degrees, so it is converted back to metres
    // for display - the shared pad then reports both layer kinds in the same unit.
    function describeGeoJsonOffset(offset) {
      if (!offset || (!offset.x && !offset.y)) return 'none';
      var centerLat = getMapCenterLat();
      var metersPerDegreeLon = (40075000 * Math.cos((centerLat * Math.PI) / 180)) / 360;
      var east = offset.x * metersPerDegreeLon;
      var north = offset.y * 111320;
      return formatShiftPairMeters(east, north);
    }

    function isXyzLayer(layer) {
      return !!layer && layer.CLASS_NAME === 'OpenLayers.Layer.XYZ';
    }

    // Shift an OL.Layer.XYZ via CSS transform so sub-tile offsets are smooth with zero
    // extra tile requests. Positive offset.x moves content west (negative translateX);
    // positive offset.y moves content south (positive translateY).
    function applyXyzLayerTransform(layer) {
      if (!isXyzLayer(layer) || !layer.div) return;
      var offset = wmsLayerOffsets[layer.name];
      if (!offset || (!offset.x && !offset.y)) {
        layer.div.style.transform = '';
        return;
      }
      var res = W.map && typeof W.map.getResolution === 'function' ? W.map.getResolution() : 0;
      if (!res || !isFinite(res)) return;
      var tx = -offset.x / res;
      var ty = offset.y / res;
      layer.div.style.transform = 'translate(' + tx + 'px, ' + ty + 'px)';
    }

    function refreshAllXyzLayerTransforms() {
      var targets = wmsTogglersOnMap();
      targets.forEach(function (entry) {
        if (!entry.toggler || entry.toggler.serviceType !== 'XYZ') return;
        entry.toggler.layerArray.forEach(function (item) {
          if (item.layer) applyXyzLayerTransform(item.layer);
        });
      });
    }

    // Apply a shift to a layer and arm its getURL patch (for WMS) or CSS transform (for XYZ),
    // so the correction is already active when the layer is switched on.
    function setWmsLayerOffset(layer, offset) {
      if (!layer) return;
      wmsLayerOffsets[layer.name] = { x: offset.x, y: offset.y };
      if (isXyzLayer(layer)) {
        applyXyzLayerTransform(layer);
      } else {
        patchWMSLayerGetURL(layer);
      }
    }

    // Reads a preset written in map terms: { west: 260, north: 20 } means the content
    // has to move 260 m west and 20 m north. east/south work as well, negatives too.
    function presetContentMeters(preset) {
      return {
        east: (preset.east || 0) - (preset.west || 0),
        north: (preset.north || 0) - (preset.south || 0),
      };
    }

    // Remember the total shift of a layer, converted to metres so the stored value is
    // independent of the map projection.
    function rememberWmsLayerOffset(layerName) {
      var meters = wmsContentMetersFromOffset(wmsLayerOffsets[layerName]);
      var stored = loadStoredLayerOffsets();
      stored[layerName] = { east: meters.east, north: meters.north };
      saveStoredLayerOffsets(stored);
    }

    // "Applied shift: 260 m W, 20 m N (built-in default)" next to the shift pad. The
    // pad is shared by both layer kinds, so the line describes whichever one is
    // selected - WMS offsets come from the preset/remembered maps, GeoJSON offsets
    // from the pad's own accumulated degrees.
    var resetAllShiftsBtn = null;

    // Populates the "Currently shifted layers" readout below the D-pad and updates the
    // "Reset Shift to All Layers" button disabled state.
    function refreshShiftedLayersList() {
      var listEl = document.getElementById('WMSShiftedLayersList');
      var entries = [];
      var hasUserShift = false;
      var attached = [];
      try {
        attached = W.map.getLayers();
      } catch (e) {
        attached = [];
      }

      var seenWmsLayerNames = {};
      for (var key in WMSLayerTogglers) {
        var toggler = WMSLayerTogglers[key];
        if (!toggler || !Array.isArray(toggler.layerArray) || !toggler.layerArray.length) continue;
        var firstLayer = toggler.layerArray[0] && toggler.layerArray[0].layer;
        if (!firstLayer) continue;
        toggler.layerArray.forEach(function (item) {
          if (item.layer) seenWmsLayerNames[item.layer.name] = true;
        });
        var offset = wmsLayerOffsets[firstLayer.name];
        var desc = describeWmsOffset(offset);
        if (desc === 'none') continue;
        var isPreset = wmsSameOffset(wmsLayerPresetOffsets[firstLayer.name], offset);
        if (!isPreset) hasUserShift = true;
        var isOnMap = toggler.layerArray.some(function (item) {
          return !!item.layer && attached.indexOf(item.layer) !== -1;
        });
        var tag = isPreset ? ' (default)' : !isOnMap ? ' (saved)' : '';
        entries.push({
          label: toggler.layerName || firstLayer.name,
          value: desc + tag,
        });
      }

      var storedWms = loadStoredLayerOffsets();
      Object.keys(storedWms).forEach(function (layerName) {
        if (seenWmsLayerNames[layerName]) return;
        var m = storedWms[layerName];
        if (!m) return;
        var desc = formatShiftPairMeters(m.east || 0, m.north || 0);
        if (desc === 'none') return;
        hasUserShift = true;
        entries.push({ label: layerName, value: desc + ' (saved)' });
      });

      Object.keys(geoJsonLayerOffsets)
        .sort()
        .forEach(function (layerName) {
          var off = geoJsonLayerOffsets[layerName];
          var desc = describeGeoJsonOffset(off);
          if (desc === 'none') return;
          hasUserShift = true;
          var isLoaded = !!findGeoJsonLayer(layerName);
          entries.push({
            label: layerName,
            value: desc + (isLoaded ? '' : ' (saved)'),
          });
        });

      if (resetAllShiftsBtn) {
        resetAllShiftsBtn.disabled = !hasUserShift;
      }
      if (!listEl) return;
      listEl.innerHTML = '';
      if (entries.length === 0) {
        listEl.appendChild(npwCreate('div', 'npw-attr-empty', 'No layers currently shifted.'));
        return;
      }
      entries.forEach(function (entry) {
        var row = npwCreate('div', 'npw-attr-row');
        var keyEl = npwCreate('span', 'npw-attr-key', entry.label);
        keyEl.title = entry.label;
        var valEl = npwCreate('span', 'npw-attr-value', entry.value);
        valEl.title = entry.value;
        row.appendChild(keyEl);
        row.appendChild(valEl);
        listEl.appendChild(row);
      });
    }
    refreshShiftedLayersListHook = refreshShiftedLayersList;

    function refreshWmsShiftStatus() {
      refreshShiftedLayersList();
      var el = document.getElementById('WMSShiftStatus');
      if (!el) return;
      var target = selectedShiftTarget();
      if (!target) {
        el.textContent = '';
        return;
      }
      if (target.type === 'geojson') {
        el.textContent = 'Applied shift: ' + describeGeoJsonOffset(geoJsonLayerOffsets[target.name]) + ' (GeoJSON layer)';
        return;
      }
      // WMS offsets are keyed by OL2 layer name, so the toggler's on-map layer is the
      // one whose shift this line reports (a toggler's layers share one offset).
      var layers = findWmsLayersForTarget(target.name);
      var wmsLayer = layers[0];
      if (!wmsLayer) {
        el.textContent = '';
        return;
      }
      var offset = wmsLayerOffsets[wmsLayer.name];
      var isZero = !offset || (!offset.x && !offset.y);
      var suffix = isZero ? '' : wmsSameOffset(wmsLayerPresetOffsets[wmsLayer.name], offset) ? ' (built-in default)' : ' (remembered)';
      el.textContent = 'Applied shift: ' + describeWmsOffset(offset) + suffix;
    }

    // Every WMS layer of the script, by OL2 layer name (a toggler can hold several).
    function allWmsLayersByName() {
      var byName = {};
      for (var key in WMSLayerTogglers) {
        WMSLayerTogglers[key].layerArray.forEach(function (item) {
          if (
            item.layer &&
            typeof item.serviceType === 'string' &&
            (item.serviceType.indexOf('WMS') === 0 || item.serviceType === 'XYZ')
          ) {
            byName[item.layer.name] = item.layer;
          }
        });
      }
      return byName;
    }

    // Built-in defaults first, then the shifts the user nudged into place earlier,
    // which take precedence over them.
    function applyStoredAndPresetShifts() {
      var layersByName = allWmsLayersByName();

      Object.keys(WMS_LAYER_SHIFT_PRESETS).forEach(function (key) {
        var toggler = WMSLayerTogglers[key];
        if (!toggler) {
          console.warn(scriptName + ': shift preset for unknown layer "' + key + '" ignored.');
          return;
        }
        var meters = presetContentMeters(WMS_LAYER_SHIFT_PRESETS[key]);
        var offset = wmsOffsetFromContentMeters(meters.east, meters.north);
        toggler.layerArray.forEach(function (item) {
          if (!item.layer || typeof item.serviceType !== 'string' || item.serviceType.indexOf('WMS') !== 0) return;
          setWmsLayerOffset(item.layer, offset);
          wmsLayerPresetOffsets[item.layer.name] = offset;
        });
        console.log(scriptName + ': default shift for "' + key + '": ' + describeWmsOffset(offset));
      });

      var stored = loadStoredLayerOffsets();
      Object.keys(stored).forEach(function (layerName) {
        var layer = layersByName[layerName];
        var meters = stored[layerName];
        if (!layer || !meters || typeof meters.east !== 'number' || typeof meters.north !== 'number') return;
        setWmsLayerOffset(layer, wmsOffsetFromContentMeters(meters.east, meters.north));
      });
    }

    // Corrections are applied before any layer can be switched on: the initial
    // syncAllTogglerVisibility, the master checkbox and every shortcut only toggle
    // visibility, so a corrected layer is already right when its first tile is drawn.
    applyStoredAndPresetShifts();

    const { tabLabel, tabPane } = await wmeSDK.Sidebar.registerScriptTab();
    const isBetabuild = /beta/i.test(scriptName);
    tabLabel.textContent = isBetabuild ? 'GIS-NP🅱️' : 'GIS-NP';
    tabLabel.title = `${scriptName} v${scriptVersion}`;
    tabLabel.id = 'sidepanel-wms';

    injectWmsPanelStyles();

    // The panel is a gradient header, a sub-tab bar (Layers / Shifting / Settings)
    // and the pane of the selected sub-tab. "Layers" holds the per-group cards
    // (opacity slider + checkbox per layer) and the "Lalitpur HN Address Wards"
    // viewport auto-loader; "Shifting" holds the layer tools (shift pad + per-layer
    // opacity); "Settings" holds the feature-layer Style Settings.
    var panel = npwCreate('div', 'npw-panel');
    panel.id = 'nepali-wms-panel';

    var panelHeader = npwCreate('div', 'npw-header');
    var panelTitle = npwCreate('a', 'npw-title', GM_info.script.name);
    panelTitle.href = 'https://greasyfork.org/en/scripts/521924';
    panelTitle.target = '_blank';
    panelTitle.title = 'Open the script page on GreasyFork';
    panelHeader.appendChild(panelTitle);
    panelHeader.appendChild(npwCreate('span', 'npw-version', 'v' + GM_info.script.version));
    panel.appendChild(panelHeader);
    tabPane.appendChild(panel);

    // --- Sub-tabs ---------------------------------------------------------
    var tabs = npwTabs(panel, [
      {
        id: 'layers',
        label: 'Layers',
        title: 'Show / hide the WMS layer groups',
        // The Nepal GIS level swatches reflect the Style Settings stroke colour, which is
        // edited on the Settings tab, so they are re-pointed whenever this tab comes back.
        onShow: function () {
          refreshNpGisLevelSwatches();
        },
      },
      {
        id: 'shifting',
        label: 'Shifting',
        title: 'Shift a layer and adjust its opacity',
        onShow: function () {
          refreshWmsShiftStatus();
        },
      },
      {
        id: 'settings',
        label: 'Settings',
        title: 'Script settings',
        // The label-field picker is built from the loaded layers, which change while
        // panning, so it is refreshed whenever this tab becomes active instead of on
        // every layer add/remove.
        onShow: function () {
          refreshLabelFieldControls(true);
        },
      },
    ]);
    var layersPane = tabs.panes.layers;
    var shiftingPane = tabs.panes.shifting;
    var settingsPane = tabs.panes.settings;

    // --- Settings tab: Style Settings (feature layers only) ------------------
    // Ported from "WME GeoFile". One global style plus an optional per-layer
    // override, persisted in IndexedDB, applied live (debounced redraw). WMS and XYZ
    // layers are deliberately untouched - they have their own opacity control.
    var styleCard = npwCard(settingsPane, 'Style Settings');
    styleCard.appendChild(npwCreate('div', 'npw-status', 'Drives the loaded feature layers (GeoJSON today; KML, KMZ, GML, GPX, WKT, ZIP later). WMS and XYZ layers are not affected.'));

    styleCard.appendChild(npwCreate('span', 'npw-small-label', 'Apply to:'));
    var styleScopeSelect = document.createElement('select');
    styleScopeSelect.id = 'npwStyleScope';
    styleScopeSelect.className = 'npw-select';
    styleCard.appendChild(styleScopeSelect);

    // --- control factories --------------------------------------------------
    function styleFieldRow(labelText) {
      var row = npwCreate('div', 'npw-field-row');
      row.appendChild(npwCreate('span', 'npw-field-label', labelText));
      styleCard.appendChild(row);
      return row;
    }

    function styleToggleBox(id, text, title) {
      var wrap = npwCreate('label', 'npw-field-toggle');
      wrap.title = title || text;
      var box = document.createElement('input');
      box.type = 'checkbox';
      box.id = id;
      box.className = 'npw-checkbox';
      wrap.appendChild(box);
      wrap.appendChild(document.createTextNode(text));
      return { wrap: wrap, box: box };
    }

    function styleNumberInput(id, min, max, step) {
      var input = document.createElement('input');
      input.type = 'number';
      input.id = id;
      input.className = 'npw-number';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      return input;
    }

    function styleRangeControl(id, min, max, step, formatter) {
      var input = document.createElement('input');
      input.type = 'range';
      input.id = id;
      input.className = 'npw-opacity-slider';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      var valueEl = npwCreate('span', 'npw-opacity-value', '');
      var readout = function () {
        valueEl.textContent = formatter(parseFloat(input.value));
      };
      input.addEventListener('input', readout);
      return { input: input, valueEl: valueEl, readout: readout };
    }

    // --- Label field ---------------------------------------------------------
    // Which property - or ${attr} template - becomes the label. The property keys differ
    // per layer, so the list is rebuilt from the features of the selected scope, and it
    // can be set on ANY layer type, including those that are unlabelled by default.
    styleCard.appendChild(npwCreate('span', 'npw-small-label', 'Label field:'));
    var labelFieldSelect = document.createElement('select');
    labelFieldSelect.id = 'npwStyleLabelField';
    labelFieldSelect.className = 'npw-select';
    labelFieldSelect.title =
      'Pick a property to label the features with. Selecting one fills the box below, which stays editable so the value can be turned into a template.';
    styleCard.appendChild(labelFieldSelect);

    var labelTemplateInput = document.createElement('input');
    labelTemplateInput.type = 'text';
    labelTemplateInput.id = 'npwStyleLabelTemplate';
    labelTemplateInput.className = 'npw-input';
    labelTemplateInput.placeholder = 'Property name, or template: ${district} - ${gapa_napa}';
    labelTemplateInput.title =
      'A bare property name labels with that value. Use ${propertyName} to combine several, and \\n for a line break.';
    styleCard.appendChild(labelTemplateInput);

    var labelAttrList = npwCreate('div', 'npw-attr-list');
    styleCard.appendChild(labelAttrList);

    // --- Stroke colour + label size ---
    var strokeRow = styleFieldRow('Stroke Color');
    var styleStrokeInput = document.createElement('input');
    styleStrokeInput.type = 'color';
    styleStrokeInput.id = 'npwStyleStroke';
    styleStrokeInput.className = 'npw-color';
    strokeRow.appendChild(styleStrokeInput);
    strokeRow.appendChild(npwCreate('span', 'npw-field-label', 'Font Size'));
    var fontSizeInput = styleNumberInput('npwStyleFontSize', 0, 40, 1);
    strokeRow.appendChild(fontSizeInput);

    // --- Label colour + "match stroke" ---
    var labelRow = styleFieldRow('Label Color');
    var styleLabelColorInput = document.createElement('input');
    styleLabelColorInput.type = 'color';
    styleLabelColorInput.id = 'npwStyleLabelColor';
    styleLabelColorInput.className = 'npw-color';
    labelRow.appendChild(styleLabelColorInput);
    var labelSync = styleToggleBox('npwStyleLabelSync', 'Match stroke', 'Use the stroke colour for the label text');
    labelRow.appendChild(labelSync.wrap);

    // --- Outline colour + "match stroke" ---
    var outlineRow = styleFieldRow('Outline Color');
    var styleOutlineColorInput = document.createElement('input');
    styleOutlineColorInput.type = 'color';
    styleOutlineColorInput.id = 'npwStyleOutlineColor';
    styleOutlineColorInput.className = 'npw-color';
    outlineRow.appendChild(styleOutlineColorInput);
    var outlineSync = styleToggleBox('npwStyleOutlineSync', 'Match stroke', 'Use the stroke colour for the label outline');
    outlineRow.appendChild(outlineSync.wrap);

    // --- Outline width + "relative to font size" ---
    var outlineWidthRow = styleFieldRow('Outline Width');
    var styleOutlineWidthInput = styleNumberInput('npwStyleOutlineWidth', 0, 20, 0.5);
    outlineWidthRow.appendChild(styleOutlineWidthInput);
    var outlineRelative = styleToggleBox('npwStyleOutlineRelative', 'Relative to font size', 'Calculate the outline width as font size / 4');
    outlineWidthRow.appendChild(outlineRelative.wrap);

    // --- Fill opacity ---
    var fillRow = styleFieldRow('Fill Opacity');
    var fillControl = styleRangeControl('npwStyleFillOpacity', 0, 1, 0.01, function (value) {
      return Math.round(value * 100) + '%';
    });
    fillRow.appendChild(fillControl.input);
    fillRow.appendChild(fillControl.valueEl);

    // --- Line stroke: size ---
    var lineSizeRow = styleFieldRow('Line Size');
    var styleLineSizeInput = styleNumberInput('npwStyleLineSize', 0, 20, 0.5);
    lineSizeRow.appendChild(styleLineSizeInput);

    // --- Line stroke: style radios ---
    var lineStyleRow = npwCreate('div', 'npw-radio-row');
    lineStyleRow.appendChild(npwCreate('span', 'npw-field-label', 'Line Style'));
    var lineStyleOptions = npwCreate('div', 'npw-radio-options');
    var styleLineStyleRadios = [];
    ['solid', 'dash', 'dot'].forEach(function (value) {
      var option = npwCreate('label', 'npw-radio-option');
      var radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'npwStyleLineStyle';
      radio.value = value;
      option.appendChild(radio);
      option.appendChild(document.createTextNode(value.charAt(0).toUpperCase() + value.slice(1)));
      lineStyleOptions.appendChild(option);
      styleLineStyleRadios.push(radio);
    });
    lineStyleRow.appendChild(lineStyleOptions);
    styleCard.appendChild(lineStyleRow);

    // --- Line stroke: opacity ---
    var lineOpacityRow = styleFieldRow('Line Opacity');
    var lineOpacityControl = styleRangeControl('npwStyleLineOpacity', 0, 1, 0.05, function (value) {
      return Math.round(value * 100) + '%';
    });
    lineOpacityRow.appendChild(lineOpacityControl.input);
    lineOpacityRow.appendChild(lineOpacityControl.valueEl);

    // --- Label position (horizontal + vertical = OL2 labelAlign) ---
    var posRow = npwCreate('div', 'npw-radio-row');
    posRow.appendChild(npwCreate('span', 'npw-field-label', 'Label Position'));
    var posOptions = npwCreate('div', 'npw-radio-options');
    var stylePosRadios = { h: [], v: [] };
    [
      ['h', [['l', 'Left'], ['c', 'Center'], ['r', 'Right']]],
      ['v', [['t', 'Top'], ['m', 'Middle'], ['b', 'Bottom']]],
    ].forEach(function (group) {
      group[1].forEach(function (pair) {
        var option = npwCreate('label', 'npw-radio-option');
        var radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = 'npwStyleLabelPos' + group[0].toUpperCase();
        radio.value = pair[0];
        option.appendChild(radio);
        option.appendChild(document.createTextNode(pair[1]));
        posOptions.appendChild(option);
        stylePosRadios[group[0]].push(radio);
      });
    });
    posRow.appendChild(posOptions);
    styleCard.appendChild(posRow);

    var styleCardStatus = npwCreate('div', 'npw-status', '');
    styleCard.appendChild(styleCardStatus);

    var styleBtnRow = npwButtonRow(styleCard);
    var styleResetGlobalBtn = npwButton(styleBtnRow, 'Reset to defaults', 'Reset the global style; per-layer overrides are kept', 'accent');
    var styleResetLayerBtn = npwButton(styleBtnRow, 'Reset this layer', 'Drop this layer\'s override so it follows the global style again', 'neutral');

    // The scope dropdown value is "global" or "layer:<layerName>".
    function styleScopeLayerName() {
      var value = styleScopeSelect.value || 'global';
      return value.indexOf(STYLE_LAYER_KEY_PREFIX) === 0 ? value.slice(STYLE_LAYER_KEY_PREFIX.length) : null;
    }

    function readStyleControls() {
      var style = {};
      Object.keys(FEATURE_STYLE_DEFAULTS).forEach(function (key) {
        style[key] = FEATURE_STYLE_DEFAULTS[key];
      });
      style.strokeColor = styleStrokeInput.value;
      style.fontSize = Number(fontSizeInput.value) || FEATURE_STYLE_DEFAULTS.fontSize;
      style.labelColorSync = labelSync.box.checked;
      style.labelColor = styleLabelColorInput.value;
      style.outlineColorSync = outlineSync.box.checked;
      style.outlineColor = styleOutlineColorInput.value;
      style.outlineWidthRelative = outlineRelative.box.checked;
      style.outlineWidth = Number(styleOutlineWidthInput.value) || 0;
      style.fillOpacity = parseFloat(fillControl.input.value);
      style.lineSize = Number(styleLineSizeInput.value) || 0;
      style.lineOpacity = parseFloat(lineOpacityControl.input.value);
      var horizontal = stylePosRadios.h.filter(function (radio) { return radio.checked; })[0];
      var vertical = stylePosRadios.v.filter(function (radio) { return radio.checked; })[0];
      style.labelPos = (horizontal || stylePosRadios.h[1]).value + (vertical || stylePosRadios.v[1]).value;
      var lineStyleRadio = styleLineStyleRadios.filter(function (radio) { return radio.checked; })[0];
      style.lineStyle = lineStyleRadio ? lineStyleRadio.value : FEATURE_STYLE_DEFAULTS.lineStyle;
      style.labelField = currentLabelFieldValue();
      return style;
    }

    function populateStyleControls(style) {
      styleStrokeInput.value = style.strokeColor;
      fontSizeInput.value = String(style.fontSize);
      labelSync.box.checked = !!style.labelColorSync;
      styleLabelColorInput.value = style.labelColor;
      styleLabelColorInput.disabled = !!style.labelColorSync;
      outlineSync.box.checked = !!style.outlineColorSync;
      styleOutlineColorInput.value = style.outlineColor;
      styleOutlineColorInput.disabled = !!style.outlineColorSync;
      outlineRelative.box.checked = !!style.outlineWidthRelative;
      styleOutlineWidthInput.value = String(style.outlineWidth);
      styleOutlineWidthInput.disabled = !!style.outlineWidthRelative;
      fillControl.input.value = String(style.fillOpacity);
      fillControl.readout();
      styleLineSizeInput.value = String(style.lineSize);
      lineOpacityControl.input.value = String(style.lineOpacity);
      lineOpacityControl.readout();
      styleLineStyleRadios.forEach(function (radio) {
        radio.checked = radio.value === style.lineStyle;
      });
      stylePosRadios.h.forEach(function (radio) {
        radio.checked = style.labelPos.charAt(0) === radio.value;
      });
      stylePosRadios.v.forEach(function (radio) {
        radio.checked = style.labelPos.charAt(1) === radio.value;
      });
    }

    /** The labelField value the two label controls currently describe. */
    function currentLabelFieldValue() {
      if (labelFieldSelect.value === LABEL_FIELD_NONE) return LABEL_FIELD_NONE;
      return labelTemplateInput.value.trim() || LABEL_FIELD_BUILTIN;
    }

    // Property keys available in the selected scope, taken from the first feature of each
    // layer. `__bbox` is our own windowing bookkeeping and `custom_label` is the built-in
    // label, so neither is offered as a label source.
    function labelFieldKeys() {
      var layerName = styleScopeLayerName();
      var keys = [];
      var seen = {};
      loadedGeoJSONLayers.forEach(function (info) {
        if (layerName && info.name !== layerName) return;
        var sample = info.sdkFeatures && info.sdkFeatures[0] && info.sdkFeatures[0].properties;
        if (!sample) return;
        Object.keys(sample).forEach(function (key) {
          if (key === '__bbox' || key === 'custom_label' || seen[key]) return;
          seen[key] = true;
          keys.push(key);
        });
      });
      keys.sort();
      return keys;
    }

    /** Rebuilds the label-field select, the template box and the attribute list. */
    function refreshLabelFieldControls(force) {
      if (!labelFieldSelect) return; // the Style Settings card is not built yet
      // Layer churn while panning would otherwise rebuild this on every add/remove, even
      // with the Settings tab closed. `force` is used by the tab's onShow hook and after
      // a publish, i.e. whenever somebody is actually looking at it.
      if (!force && settingsPane && settingsPane.hidden) return;

      var layerName = styleScopeLayerName();
      var current = rawStyleValues(layerName).labelField || '';
      var keys = labelFieldKeys();

      labelFieldSelect.innerHTML = '';
      var addOption = function (value, text) {
        var el = document.createElement('option');
        el.value = value;
        el.textContent = text;
        labelFieldSelect.appendChild(el);
      };
      addOption(LABEL_FIELD_BUILTIN, 'Built-in (layer default)');
      keys.forEach(function (key) {
        addOption(key, key);
      });
      addOption(LABEL_FIELD_NONE, '\u2014 No label \u2014');
      // Only shown when the saved value is not one of the options above, i.e. a template.
      if (current && current !== LABEL_FIELD_NONE && keys.indexOf(current) === -1) {
        addOption(LABEL_FIELD_CUSTOM, 'Custom template');
      }

      if (current === LABEL_FIELD_NONE) labelFieldSelect.value = LABEL_FIELD_NONE;
      else if (!current) labelFieldSelect.value = LABEL_FIELD_BUILTIN;
      else if (keys.indexOf(current) !== -1) labelFieldSelect.value = current;
      else labelFieldSelect.value = LABEL_FIELD_CUSTOM;

      labelTemplateInput.value = current === LABEL_FIELD_NONE ? '' : current;
      labelTemplateInput.disabled = current === LABEL_FIELD_NONE;
      labelFieldSelect.disabled = loadedGeoJSONLayers.length === 0;

      // The read-only attribute list is what makes the picker usable on the municipality
      // KML, whose ArcGIS names (GAPA_NAP_2, GN_TYPE_13) are otherwise pure guesswork.
      labelAttrList.innerHTML = '';
      var sampleInfo = layerName ? findGeoJsonLayer(layerName) : loadedGeoJSONLayers[0];
      var sampleProps =
        sampleInfo && sampleInfo.sdkFeatures && sampleInfo.sdkFeatures[0] && sampleInfo.sdkFeatures[0].properties;
      if (!sampleProps) {
        labelAttrList.appendChild(npwCreate('div', 'npw-attr-empty', 'No layer loaded yet.'));
        return;
      }
      Object.keys(sampleProps).forEach(function (key) {
        if (key === '__bbox') return;
        var row = npwCreate('div', 'npw-attr-row');
        row.appendChild(npwCreate('span', 'npw-attr-key', key));
        row.appendChild(npwCreate('span', 'npw-attr-value', npwAttrPreview(sampleProps[key])));
        labelAttrList.appendChild(row);
      });
    }

    /** Saves a labelField into the current scope and re-syncs the controls. */
    function publishLabelField(value) {
      var style = readStyleControls();
      style.labelField = value;
      var layerName = styleScopeLayerName();
      if (layerName) saveLayerFeatureStyle(layerName, style);
      else saveGlobalFeatureStyle(style);
      refreshLabelFieldControls(true);
      styleCardStatus.textContent = layerName
        ? 'Label field saved for ' + layerName + '.'
        : 'Label field saved for the global style.';
    }

    function loadStyleScope() {
      var layerName = styleScopeLayerName();
      populateStyleControls(rawStyleValues(layerName));
      refreshLabelFieldControls();
      styleResetLayerBtn.disabled = !layerName;
      styleCardStatus.textContent = layerName
        ? 'Editing the override for ' + layerName + '.'
        : 'Editing the global style used by every feature layer without an override.';
    }

    function onStyleControlChange() {
      var style = readStyleControls();
      // Keep the dependent controls in step with their switches.
      styleLabelColorInput.disabled = style.labelColorSync;
      styleOutlineColorInput.disabled = style.outlineColorSync;
      if (style.labelColorSync) {
        style.labelColor = style.strokeColor;
        styleLabelColorInput.value = style.strokeColor;
      }
      if (style.outlineColorSync) {
        style.outlineColor = style.strokeColor;
        styleOutlineColorInput.value = style.strokeColor;
      }
      styleOutlineWidthInput.disabled = style.outlineWidthRelative;
      if (style.outlineWidthRelative) {
        styleOutlineWidthInput.value = String(Number(style.fontSize) / 4);
      }
      var layerName = styleScopeLayerName();
      if (layerName) saveLayerFeatureStyle(layerName, style);
      else saveGlobalFeatureStyle(style);
    }

    [
      styleStrokeInput, fontSizeInput, styleLabelColorInput, styleOutlineColorInput,
      styleOutlineWidthInput, styleLineSizeInput, fillControl.input, lineOpacityControl.input,
    ].forEach(function (control) {
      control.addEventListener('input', onStyleControlChange);
      control.addEventListener('change', onStyleControlChange);
    });
    [labelSync.box, outlineSync.box, outlineRelative.box]
      .concat(styleLineStyleRadios, stylePosRadios.h, stylePosRadios.v)
      .forEach(function (control) {
        control.addEventListener('change', onStyleControlChange);
      });

    styleScopeSelect.addEventListener('change', loadStyleScope);

    // Selecting a property fills the template box rather than replacing it, so the value
    // stays editable and "${district} - ${gapa_napa}" can be typed on top of a pick.
    labelFieldSelect.addEventListener('change', function () {
      var value = labelFieldSelect.value;
      if (value === LABEL_FIELD_CUSTOM) {
        labelTemplateInput.focus(); // display-only state - nothing to publish
        return;
      }
      labelTemplateInput.value =
        value === LABEL_FIELD_BUILTIN || value === LABEL_FIELD_NONE ? '' : value;
      labelTemplateInput.disabled = value === LABEL_FIELD_NONE;
      publishLabelField(value);
    });
    labelTemplateInput.addEventListener('change', function () {
      publishLabelField(labelTemplateInput.value.trim() || LABEL_FIELD_BUILTIN);
    });

    styleResetGlobalBtn.addEventListener('click', function () {
      clearGlobalFeatureStyle();
      loadStyleScope();
      styleCardStatus.textContent = 'Global style reset to defaults.';
    });
    styleResetLayerBtn.addEventListener('click', function () {
      var layerName = styleScopeLayerName();
      if (!layerName) return;
      clearLayerFeatureStyle(layerName);
      loadStyleScope();
      styleCardStatus.textContent = layerName + ' now follows the global style.';
    });

    fillStyleScopeSelect();
    loadStyleScope();

    // --- Settings tab: Postal Codes (Google Sheet -> ward features) ----------
    buildPostalCard(settingsPane, function () {
      refreshLabelFieldControls(true);
    });

    // --- Postal code in the feature edit panel ---------------------------------
    // wme-feature-editor-opened is the PRIMARY trigger: it fires when the panel opens and
    // names the feature type, so a feature is handled as soon as its panel appears (and an
    // unrelated panel drops a card left over from the previous selection).
    //
    // Segments AND venues are handled. Google places are NOT: the address Google carries is
    // often wrong (see postalUpdateAddressCard) and there is no reliable way to know whether
    // the one on screen belongs to the ward the place sits in, so no card is shown for them.
    wmeSDK.Events.on({
      eventName: 'wme-feature-editor-opened',
      eventHandler: function (evt) {
        if (evt && (evt.featureType === 'segment' || evt.featureType === 'venue')) {
          postalScheduleAddressCard(80);
        } else {
          postalRemoveAddressCard();
        }
      },
    });
    // wme-selection-changed stays as the fallback: it also covers a selection change made
    // while the panel is ALREADY open, which does not re-open it. The first pass catches a
    // segment that was selected before the script finished loading.
    wmeSDK.Events.on({
      eventName: 'wme-selection-changed',
      eventHandler: function () {
        postalScheduleAddressCard();
      },
    });
    postalScheduleAddressCard(400);

    // One card per layer group, with the per-layer checkboxes.
    buildLayerCategoryPanels(layersPane);
    // Now that the checkboxes exist, push the stored state onto the OL2 layers.
    syncAllTogglerVisibility();

    // --- Layer tools: pick a layer for shifting / per-layer opacity ---
    var section = npwCard(shiftingPane, 'Layer tools');
    section.id = 'WMS';
    // One dropdown for both kinds of layer: the WMS layers on the map and the
    // GeoJSON layers loaded from the "Layers" tab (see fillWMSLayersSelectList).
    section.appendChild(npwCreate('span', 'npw-small-label', 'Layer to shift (WMS or GeoJSON, switched on):'));
    var WMSSelect = document.createElement('select');
    WMSSelect.id = 'WMSLayersSelect';
    WMSSelect.className = 'npw-select';
    section.appendChild(WMSSelect);
    var opacityRange = document.createElement('input');
    var opacityLabel = document.createElement('label');
    opacityRange.type = 'range';
    opacityRange.min = 0;
    opacityRange.max = 100;
    opacityRange.value = 100;
    opacityRange.className = 'npw-opacity-slider';
    opacityRange.id = 'WMSOpacity';
    opacityLabel.textContent = 'Layer transparency: ' + opacityRange.value + ' %';
    opacityLabel.className = 'npw-small-label';
    opacityLabel.id = 'WMSOpacityLabel';
    opacityLabel.htmlFor = opacityRange.id;
    section.appendChild(opacityLabel);
    section.appendChild(opacityRange);

    // Shift controls (3x3 pad)
    var shiftContainer = document.createElement('div');
    shiftContainer.style.marginTop = '8px';
    shiftContainer.appendChild(npwCreate('span', 'npw-small-label', 'Shift distance (meters):'));
    var distanceInput = document.createElement('input');
    distanceInput.type = 'number';
    distanceInput.value = 1;
    distanceInput.min = 1;
    distanceInput.className = 'npw-input';
    distanceInput.id = 'WMSShiftDistance';
    shiftContainer.appendChild(distanceInput);
    npwBuildShiftPad(
      shiftContainer,
      function (direction) {
        shiftSelectedLayer(direction);
      },
      function () {
        resetSelectedLayerShift();
      }
    );
    resetAllShiftsBtn = npwButton(
      shiftContainer,
      'Reset Shift to All Layers',
      'Reset user shifts across all WMS, XYZ, and GeoJSON layers',
      'danger'
    );
    resetAllShiftsBtn.addEventListener('click', function () {
      resetAllLayerShifts();
    });
    section.appendChild(shiftContainer);

    // Shows the shift currently applied to the selected layer, including a built-in
    // default - feedback that an inaccurate service is already corrected on load.
    var wmsShiftStatus = npwCreate('div', 'npw-status', '');
    wmsShiftStatus.id = 'WMSShiftStatus';
    section.appendChild(wmsShiftStatus);

    var shiftedListLabel = npwCreate('span', 'npw-small-label', 'Currently shifted layers:');
    shiftedListLabel.style.marginTop = '8px';
    section.appendChild(shiftedListLabel);
    var shiftedLayersListEl = npwCreate('div', 'npw-attr-list');
    shiftedLayersListEl.id = 'WMSShiftedLayersList';
    section.appendChild(shiftedLayersListEl);
    refreshShiftedLayersList();

    // Helper: patch getURL to apply offset
    function patchWMSLayerGetURL(layer) {
      if (!layer || layer._wmsShiftPatched) return;
      const origGetURL = layer.getURL;
      layer._wmsShiftPatched = true;
      layer.getURL = function (bounds) {
        const offset = wmsLayerOffsets?.[layer.name] ?? { x: 0, y: 0 };
        const newBounds = bounds.clone();
        newBounds.right += offset.x;
        newBounds.left += offset.x;
        newBounds.top += offset.y;
        newBounds.bottom += offset.y;
        return origGetURL.call(this, newBounds);
      };
    }

    // Helper to shift a WMS layer. The pad passes the TOGGLER key (the dropdown value
    // after "wms:"), and every layer of that toggler which is on the map is shifted -
    // exactly the set its checkbox controls.
    function shiftLayer(direction, togglerKey, dist) {
      if (!togglerKey || !dist) return;
      var layers = findWmsLayersForTarget(togglerKey);
      if (!layers.length) {
        // Never fail silently: an empty result is what made the pad look dead.
        WazeToastr.Alerts.warning('Layer Not On Map', 'Switch the layer on first, then shift it.', false, false, 2500);
        return;
      }
      var map = W.map;
      var proj = map.getProjectionObject();
      var dx = 0,
        dy = 0;
      var diag = dist * 0.7071; // sqrt(2)/2 for diagonal
      if (proj && proj.projCode === 'EPSG:4326') {
        var centerLat = getMapCenterLat();
        var metersPerDegreeLat = 111320;
        var metersPerDegreeLon = (40075000 * Math.cos((centerLat * Math.PI) / 180)) / 360;
        switch (direction) {
          case 'up':
            dy = -dist / metersPerDegreeLat;
            break;
          case 'down':
            dy = dist / metersPerDegreeLat;
            break;
          case 'left':
            dx = dist / metersPerDegreeLon;
            break;
          case 'right':
            dx = -dist / metersPerDegreeLon;
            break;
          case 'upleft':
            dx = diag / metersPerDegreeLon;
            dy = -diag / metersPerDegreeLat;
            break;
          case 'upright':
            dx = -diag / metersPerDegreeLon;
            dy = -diag / metersPerDegreeLat;
            break;
          case 'downleft':
            dx = diag / metersPerDegreeLon;
            dy = diag / metersPerDegreeLat;
            break;
          case 'downright':
            dx = -diag / metersPerDegreeLon;
            dy = diag / metersPerDegreeLat;
            break;
        }
      } else {
        switch (direction) {
          case 'up':
            dy = -dist;
            break;
          case 'down':
            dy = dist;
            break;
          case 'left':
            dx = dist;
            break;
          case 'right':
            dx = -dist;
            break;
          case 'upleft':
            dx = diag;
            dy = -diag;
            break;
          case 'upright':
            dx = -diag;
            dy = -diag;
            break;
          case 'downleft':
            dx = diag;
            dy = diag;
            break;
          case 'downright':
            dx = -diag;
            dy = diag;
            break;
        }
      }
      // Apply the same step to every layer of the toggler, remembering each one so the
      // correction survives a page reload.
      layers.forEach(function (layer) {
        if (!wmsLayerOffsets[layer.name]) wmsLayerOffsets[layer.name] = { x: 0, y: 0 };
        wmsLayerOffsets[layer.name].x += dx;
        wmsLayerOffsets[layer.name].y += dy;
        if (!wmsLayerOriginalOffsets[layer.name]) {
          wmsLayerOriginalOffsets[layer.name] = { x: 0, y: 0 };
        }
        rememberWmsLayerOffset(layer.name);
        if (isXyzLayer(layer)) {
          applyXyzLayerTransform(layer);
        } else {
          patchWMSLayerGetURL(layer);
          layer.redraw();
        }
      });
      refreshWmsShiftStatus();
      // Show WazeToastr alert
      WazeToastr.Alerts.info('Layer Shifted', `Layer shifted to ${dist} metres ${direction}. Please wait for fully load.`, false, false, 2000);
    }
    // Reset the shift of every on-map layer of the given toggler back to its built-in
    // default (its published position when it has none).
    function resetWMSLayerShift(togglerKey) {
      if (!togglerKey) return;
      var layers = findWmsLayersForTarget(togglerKey);
      if (!layers.length) {
        WazeToastr.Alerts.warning('Layer Not On Map', 'Switch the layer on first, then reset it.', false, false, 2500);
        return;
      }
      var stored = loadStoredLayerOffsets();
      var presetText = null;
      layers.forEach(function (layer) {
        var preset = wmsLayerPresetOffsets[layer.name];
        if (presetText === null && preset) presetText = describeWmsOffset(preset);
        wmsLayerOffsets[layer.name] = preset ? { x: preset.x, y: preset.y } : { x: 0, y: 0 };
        delete stored[layer.name];
        if (isXyzLayer(layer)) {
          applyXyzLayerTransform(layer);
        } else {
          patchWMSLayerGetURL(layer);
          layer.redraw();
        }
      });
      saveStoredLayerOffsets(stored);
      refreshWmsShiftStatus();
      // Show WazeToastr alert on reset
      var resetMessage = presetText
        ? 'Layer shift reset to the built-in default (' + presetText + ').'
        : 'Layer shift has been reset to default.';
      WazeToastr.Alerts.info('Layer Reset', resetMessage, false, false, 2000);
    }

    // --- Shared shift pad ---------------------------------------------------
    // ONE set of buttons drives whichever layer the "Layer tools" dropdown has
    // selected. Only the dispatch is shared: the WMS engine moves the requested bbox
    // (content travels the other way) while the GeoJSON engine translates feature
    // coordinates, and their direction tables are deliberately mirrored. Routing to
    // the two existing engines keeps both behaviours intact.
    async function shiftSelectedLayer(direction) {
      var target = selectedShiftTarget();
      var distInput = document.getElementById('WMSShiftDistance');
      var dist = distInput ? parseFloat(distInput.value) || 0 : 0;
      if (!target || !dist) {
        WazeToastr.Alerts.warning('Selection Required', 'Please select a layer and enter a shift distance.', false, false, 2000);
        return;
      }
      if (target.type === 'geojson') {
        await shiftGeoJsonLayer(direction, target.name, dist);
        refreshWmsShiftStatus();
      } else {
        shiftLayer(direction, target.name, dist);
      }
    }

    async function resetSelectedLayerShift() {
      var target = selectedShiftTarget();
      if (!target) {
        WazeToastr.Alerts.warning('Selection Required', 'Please select a layer to reset.', false, false, 2000);
        return;
      }
      if (target.type === 'geojson') {
        await resetGeoJsonShift(target.name);
        refreshWmsShiftStatus();
      } else {
        resetWMSLayerShift(target.name);
      }
    }

    async function resetAllLayerShifts() {
      var resetCount = 0;

      // 1. Reset all WMS and XYZ layers back to built-in presets (or {0, 0}).
      var attached = [];
      try {
        attached = W.map.getLayers();
      } catch (e) {
        attached = [];
      }
      var layersByName = allWmsLayersByName();
      var storedWms = loadStoredLayerOffsets();
      var wmsNames = {};
      Object.keys(layersByName).forEach(function (n) { wmsNames[n] = true; });
      Object.keys(wmsLayerOffsets).forEach(function (n) { wmsNames[n] = true; });
      Object.keys(storedWms).forEach(function (n) { wmsNames[n] = true; });

      Object.keys(wmsNames).forEach(function (layerName) {
        var preset = wmsLayerPresetOffsets[layerName] || { x: 0, y: 0 };
        var cur = wmsLayerOffsets[layerName];
        var hadStored = Object.prototype.hasOwnProperty.call(storedWms, layerName);
        var changed = hadStored || (cur && !wmsSameOffset(cur, preset));
        if (!changed) return;
        resetCount++;
        wmsLayerOffsets[layerName] = { x: preset.x, y: preset.y };
        var layer = layersByName[layerName];
        if (!layer) return;
        var isOnMap = attached.indexOf(layer) !== -1;
        if (isXyzLayer(layer)) {
          applyXyzLayerTransform(layer);
        } else if (isOnMap) {
          patchWMSLayerGetURL(layer);
          layer.redraw();
        }
      });
      saveStoredLayerOffsets({});

      // 2. Reset all GeoJSON feature layers (loaded + remembered off-map offsets).
      for (var i = 0; i < loadedGeoJSONLayers.length; i++) {
        var info = loadedGeoJSONLayers[i];
        var off = geoJsonLayerOffsets[info.name];
        if (off && (off.x || off.y)) {
          translateGeoJsonFeatures(info.sdkFeatures, -off.x, -off.y);
          if (lmcViewFilterEnabled) {
            await wmeSDK.Map.removeAllFeaturesFromLayer({ layerName: info.name });
            lmcLayerWindows[info.name] = { box: null, ids: {} };
            await windowLayerFeatures(info, true);
          } else {
            await redrawGeoJsonLayer(info);
          }
        }
      }
      var geoNames = Object.keys(geoJsonLayerOffsets);
      geoNames.forEach(function (name) {
        var off = geoJsonLayerOffsets[name];
        if (off && (off.x || off.y)) resetCount++;
      });
      geoJsonLayerOffsets = {};
      saveGeoJsonOffsetsState();

      refreshWmsShiftStatus();
      if (resetCount > 0) {
        WazeToastr.Alerts.success('All Shifts Reset', 'Reset shifts across all shifted layers.', false, false, 2000);
      } else {
        WazeToastr.Alerts.info('No Shifts', 'No layers currently have custom shifts.', false, false, 2000);
      }
    }

    // Sync the per-layer opacity slider with whichever layer is selected in the dropdown.
    // Supports both WMS layers (via findWmsLayersForTarget) and SDK GeoJSON feature layers
    // (via wmeSDK.Map.getLayerOpacity / setLayerOpacity).
    async function syncOpacityControlToSelection() {
      var target = selectedShiftTarget();
      if (!target) {
        opacityRange.disabled = true;
        opacityLabel.textContent = 'Layer transparency: —';
        return;
      }
      if (target.type === 'wms') {
        var layers = findWmsLayersForTarget(target.name);
        if (!layers.length) {
          opacityRange.disabled = true;
          opacityLabel.textContent = 'Layer transparency: —';
          return;
        }
        opacityRange.disabled = false;
        var wmsOpacity = typeof layers[0].opacity === 'number' ? layers[0].opacity : 1;
        opacityRange.value = Math.round(wmsOpacity * 100);
        opacityLabel.textContent = 'Layer transparency: ' + opacityRange.value + ' %';
        return;
      }
      if (target.type === 'geojson') {
        try {
          var sdkOpacity = await wmeSDK.Map.getLayerOpacity({ layerName: target.name });
          opacityRange.disabled = false;
          opacityRange.value = Math.round((typeof sdkOpacity === 'number' ? sdkOpacity : 1) * 100);
          opacityLabel.textContent = 'Layer transparency: ' + opacityRange.value + ' %';
        } catch (e) {
          opacityRange.disabled = true;
          opacityLabel.textContent = 'Layer transparency: —';
        }
        return;
      }
      opacityRange.disabled = true;
      opacityLabel.textContent = 'Layer transparency: —';
    }


    // --- "Lalitpur HN Address Wards" - viewport auto-loader -------------------
    // Loads the ticked wards' address points + boundary from geonep.com.np whenever a
    // ward's bounding box enters the map view, and drops them again once they leave it.
    var wardCard = npwCard(layersPane, 'Lalitpur HN Address Wards', {
      collapsible: true,
      storageKey: 'lalitpur-hn-wards',
    });
    wardCard.id = 'LMCWardGroup';
    var wardBody = wardCard.npwBody;

    wardBody.appendChild(npwCreate('div', 'npw-status', 'Loads the address points and boundary of every ticked ward that is inside the map view. Zoom ' + LMC_MIN_ZOOM + '+ and switch the layer on.'));

    // Master switch for the whole group.
    var lmcMasterRow = npwCreate('div', 'npw-layer-item');
    var lmcMasterCheckbox = document.createElement('input');
    lmcMasterCheckbox.type = 'checkbox';
    lmcMasterCheckbox.className = 'npw-checkbox';
    lmcMasterCheckbox.id = 'lmcAutoToggle';
    lmcMasterCheckbox.checked = lmcAutoEnabled;
    var lmcMasterLabel = npwCreate('label', 'npw-label', 'Auto-load ticked wards in view');
    lmcMasterLabel.title = 'Load the address points and boundary of every ticked ward that intersects the current viewport';
    lmcMasterLabel.addEventListener('click', function () {
      lmcMasterCheckbox.checked = !lmcMasterCheckbox.checked;
      lmcMasterCheckbox.dispatchEvent(new Event('change'));
    });
    lmcMasterRow.appendChild(lmcMasterCheckbox);
    lmcMasterRow.appendChild(lmcMasterLabel);
    wardBody.appendChild(lmcMasterRow);

    // Off-screen cleanup toggle.
    var lmcRemoveRow = npwCreate('div', 'npw-layer-item');
    var lmcRemoveCheckbox = document.createElement('input');
    lmcRemoveCheckbox.type = 'checkbox';
    lmcRemoveCheckbox.className = 'npw-checkbox';
    lmcRemoveCheckbox.id = 'lmcAutoRemove';
    lmcRemoveCheckbox.checked = lmcAutoRemoveEnabled;
    var lmcRemoveLabel = npwCreate('label', 'npw-label', 'Auto-remove off-screen layers');
    lmcRemoveLabel.title = 'Remove an auto-loaded ward once it is ' + Math.round(LMC_EVICT_PADDING * 100) + '% of a viewport clear of the edges, after a ' + Math.round(LMC_EVICT_GRACE_MS / 1000) + ' s grace period';
    lmcRemoveLabel.addEventListener('click', function () {
      lmcRemoveCheckbox.checked = !lmcRemoveCheckbox.checked;
      lmcRemoveCheckbox.dispatchEvent(new Event('change'));
    });
    lmcRemoveRow.appendChild(lmcRemoveCheckbox);
    lmcRemoveRow.appendChild(lmcRemoveLabel);
    wardBody.appendChild(lmcRemoveRow);

    // View window: put only the features inside the padded view on the layers.
    var lmcViewRow = npwCreate('div', 'npw-layer-item');
    var lmcViewCheckbox = document.createElement('input');
    lmcViewCheckbox.type = 'checkbox';
    lmcViewCheckbox.className = 'npw-checkbox';
    lmcViewCheckbox.id = 'lmcViewFilter';
    lmcViewCheckbox.checked = lmcViewFilterEnabled;
    var lmcViewLabel = npwCreate('label', 'npw-label', 'Only put the current view on the map');
    lmcViewLabel.title = 'Put only the features inside the view (padded by ' + Math.round(LMC_WINDOW_PADDING * 100) + '%) on the layer instead of the whole loaded ward; the rest is added as you pan to it';
    lmcViewLabel.addEventListener('click', function () {
      lmcViewCheckbox.checked = !lmcViewCheckbox.checked;
      lmcViewCheckbox.dispatchEvent(new Event('change'));
    });
    lmcViewRow.appendChild(lmcViewCheckbox);
    lmcViewRow.appendChild(lmcViewLabel);
    wardBody.appendChild(lmcViewRow);

    lmcMasterCheckbox.addEventListener('change', function () {
      setLmcAutoEnabled(lmcMasterCheckbox.checked);
    });
    lmcRemoveCheckbox.addEventListener('change', function () {
      setLmcAutoRemoveEnabled(lmcRemoveCheckbox.checked);
    });
    lmcViewCheckbox.addEventListener('change', function () {
      setLmcViewFilterEnabled(lmcViewCheckbox.checked);
    });

    // One checkbox per ward, in a compact grid.
    wardBody.appendChild(npwCreate('span', 'npw-small-label', 'Wards (1-' + LMC_WARD_COUNT + '):'));
    var lmcWardGrid = npwCreate('div', 'npw-ward-grid');
    for (var wardNo = 1; wardNo <= LMC_WARD_COUNT; wardNo++) {
      (function (ward) {
        var item = npwCreate('label', 'npw-ward-item');
        item.title = 'Load ward ' + ward + ' when it is in view';
        var box = document.createElement('input');
        box.type = 'checkbox';
        box.className = 'npw-checkbox';
        box.id = 'lmcWard' + ward;
        box.checked = !!lmcEnabledWards[ward];
        box.addEventListener('change', function () {
          setLmcWardEnabled(ward, box.checked);
        });
        item.appendChild(box);
        item.appendChild(npwCreate('span', 'npw-ward-text', String(ward)));
        lmcWardGrid.appendChild(item);
      })(wardNo);
    }
    wardBody.appendChild(lmcWardGrid);

    var lmcStatus = npwCreate('div', 'npw-status', lmcAutoEnabled ? 'Waiting for map…' : 'Disabled');
    lmcStatus.id = 'lmcAutoStatus';
    wardBody.appendChild(lmcStatus);

    npwButton(wardBody, 'Clear auto-loaded layers', 'Remove every automatically loaded ward layer', 'danger')
      .addEventListener('click', function () {
        clearLmcViewportLayers();
      });

    npwButton(wardBody, 'Refresh LMC cache', 'Re-fetch cached Lalitpur wards (keeps old cache if server is down)', 'primary')
      .addEventListener('click', function () {
        refreshLmcCache();
      });

    // --- "KMC GIS Layers" - Kathmandu Metropolitan City GIS -------------------
    // 8 vector layers (JSON+WKT) + 2 MVT layers (Buildings & Roads at z=17) +
    // 1 House Numbers layer (8-char Plus Code cells), stored permanently in
    // IndexedDB 3 ('kmc' store, no TTL).
    var kmcCard = npwCard(layersPane, KMC_CATEGORY_NAME, {
      collapsible: true,
      storageKey: 'kmc-gis-layers',
    });
    kmcCard.id = 'KMCGisGroup';
    var kmcBody = kmcCard.npwBody;

    // "on/total" badge in the card title bar, synced via categoryCountRefreshers.
    var kmcTitleBar = kmcCard.querySelector('.npw-card-title');
    var kmcCountBadge = npwCreate('span', 'npw-card-count', '');
    kmcTitleBar.insertBefore(kmcCountBadge, kmcTitleBar.querySelector('.npw-caret'));
    var refreshKmcCount = function () {
      var on = KMC_LAYERS.filter(function (d) { return !!kmcEnabledLayers[d.key]; }).length;
      kmcCountBadge.textContent = on + '/' + KMC_LAYERS.length;
    };
    refreshKmcCount();
    categoryCountRefreshers.push(refreshKmcCount);

    // Per-group opacity slider.
    var kmcOpacityRow = npwCreate('div', 'npw-opacity-row');
    kmcOpacityRow.appendChild(npwCreate('span', 'npw-opacity-label', 'Opacity'));
    var kmcSlider = document.createElement('input');
    kmcSlider.type = 'range';
    kmcSlider.className = 'npw-opacity-slider';
    kmcSlider.min = '0';
    kmcSlider.max = '1';
    kmcSlider.step = '0.1';
    kmcSlider.value = String(kmcGroupOpacity);
    var kmcOpacityVal = npwCreate('span', 'npw-opacity-value', Math.round(kmcGroupOpacity * 100) + '%');
    kmcSlider.addEventListener('input', function () {
      var newOp = parseFloat(kmcSlider.value);
      kmcOpacityVal.textContent = Math.round(newOp * 100) + '%';
      saveCategoryOpacity(KMC_CATEGORY_NAME, newOp);
      kmcApplyGroupOpacity(newOp);
    });
    kmcOpacityRow.appendChild(kmcSlider);
    kmcOpacityRow.appendChild(kmcOpacityVal);
    kmcBody.appendChild(kmcOpacityRow);

    // Checkboxes for all 11 KMC layers.
    kmcLayerCheckboxes = {};
    KMC_LAYERS.forEach(function (def) {
      var row = npwCreate('div', 'npw-layer-item');
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'npw-checkbox';
      cb.id = 'kmcLayer_' + def.key;
      cb.checked = !!kmcEnabledLayers[def.key];
      cb.addEventListener('change', function () {
        setKmcLayerEnabled(def.key, cb.checked);
      });
      var dot = npwCreate('span', 'npw-level-dot');
      dot.style.backgroundColor = def.color;
      var lbl = npwCreate('label', 'npw-label', def.label);
      // Deliberately no htmlFor so clicking the label toggles exactly once.
      lbl.addEventListener('click', function () {
        cb.checked = !cb.checked;
        cb.dispatchEvent(new Event('change'));
      });
      row.appendChild(cb);
      row.appendChild(dot);
      row.appendChild(lbl);
      if (def.key === 'house_numbers') {
        var lookupBtn = document.createElement('button');
        lookupBtn.type = 'button';
        lookupBtn.appendChild(npwCreate('i', 'w-icon w-icon-search'));
        lookupBtn.title = 'Load house numbers & street names for the current map area (cached in IndexedDB 3)';
        lookupBtn.style.cssText = 'margin-left:auto;padding:2px 5px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--hairline,#ccc);border-radius:4px;background:var(--surface_default,#f8f9fa);color:var(--content_p1,#202124);font-size:12px;line-height:1;cursor:pointer;';
        lookupBtn.addEventListener('click', function () {
          kmcShowHouseNumbersForCenter();
        });
        row.appendChild(lookupBtn);
      }
      kmcBody.appendChild(row);
      kmcLayerCheckboxes[def.key] = cb;
    });

    // Compact KMC House Number / Road search bar.
    var kmcSearchWrap = npwCreate('div', '');
    kmcSearchWrap.style.cssText = 'margin:6px 0 4px;';
    var kmcSearchRow = npwCreate('div', '');
    kmcSearchRow.style.cssText = 'display:flex;gap:4px;align-items:center;';
    var kmcSearchInput = document.createElement('input');
    kmcSearchInput.type = 'text';
    kmcSearchInput.className = 'npw-input';
    kmcSearchInput.placeholder = 'Search house no, road, or Plus Code…';
    kmcSearchInput.style.cssText = 'flex:1 1 auto;min-width:0;margin:0;font-size:10px;padding:3px 6px;';
    var kmcSearchBtn = document.createElement('button');
    kmcSearchBtn.type = 'button';
    kmcSearchBtn.appendChild(npwCreate('i', 'w-icon w-icon-search'));
    kmcSearchBtn.title = 'Search KMC building database';
    kmcSearchBtn.style.cssText = 'flex:none;padding:3px 7px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--hairline,#ccc);border-radius:4px;background:var(--surface_default,#f8f9fa);color:var(--content_p1,#202124);font-size:13px;line-height:1;cursor:pointer;';
    kmcSearchRow.appendChild(kmcSearchInput);
    kmcSearchRow.appendChild(kmcSearchBtn);
    kmcSearchWrap.appendChild(kmcSearchRow);

    var kmcSearchResults = npwCreate('div', '');
    kmcSearchResults.style.cssText = 'max-height:140px;overflow-y:auto;margin-top:4px;display:none;border:1px solid var(--hairline,#ccc);border-radius:4px;background:var(--surface_default,#f8f9fa);';
    kmcSearchWrap.appendChild(kmcSearchResults);

    var runKmcSearch = async function () {
      var q = kmcSearchInput.value.trim();
      if (!q) {
        kmcSearchResults.style.display = 'none';
        kmcSearchResults.innerHTML = '';
        return;
      }
      setKmcStatus('Searching "' + q + '"…');
      kmcSearchResults.style.display = 'block';
      kmcSearchResults.innerHTML = '<div style="padding:5px;font-size:10px;color:var(--content_p2,#666);">Searching…</div>';
      try {
        var results = await kmcSearchBuildings(q);
        kmcSearchResults.innerHTML = '';
        if (!results.length) {
          kmcSearchResults.innerHTML = '<div style="padding:5px;font-size:10px;color:var(--content_p2,#666);">No results found.</div>';
          setKmcStatus('No KMC building matches');
          return;
        }
        setKmcStatus('Found ' + results.length + ' result(s)');
        results.forEach(function (rec) {
          var item = document.createElement('div');
          item.style.cssText = 'padding:4px 6px;border-bottom:1px solid var(--hairline,#ddd);cursor:pointer;font-size:10px;line-height:1.3;color:var(--content_p1,#202124);';
          var roadTxt = (rec.road && rec.road.road_name_en) || rec.metric_address || '';
          item.innerHTML =
            '<div style="font-weight:700;">' + kmcEscapeHtml(rec.house_no || '—') + '</div>' +
            '<div style="color:var(--content_p2,#666);">' +
            kmcEscapeHtml(roadTxt) +
            (rec.ward_no !== undefined && rec.ward_no !== null ? ' · W' + rec.ward_no : '') +
            '</div>';
          item.addEventListener('click', function () {
            kmcHighlightBuildingRecord(rec, true);
          });
          kmcSearchResults.appendChild(item);
        });
      } catch (e) {
        console.error(scriptName + ': KMC search failed', e);
        kmcSearchResults.innerHTML = '<div style="padding:5px;font-size:10px;color:#c62828;">Search failed.</div>';
        setKmcStatus('KMC search failed');
      }
    };
    kmcSearchBtn.addEventListener('click', runKmcSearch);
    kmcSearchInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        runKmcSearch();
      }
    });
    kmcBody.appendChild(kmcSearchWrap);

    // Multi-select Building Wards grid: "All" + 1..32 (mirrors LMC ward grid).
    kmcBody.appendChild(npwCreate('span', 'npw-small-label', 'Building Wards (All or 1-' + KMC_WARD_COUNT + '):'));
    var kmcWardGrid = npwCreate('div', 'npw-ward-grid');
    var kmcWardBoxMap = {};

    var kmcAllItem = npwCreate('label', 'npw-ward-item');
    kmcAllItem.title = 'Show buildings for all KMC wards';
    var kmcAllBox = document.createElement('input');
    kmcAllBox.type = 'checkbox';
    kmcAllBox.className = 'npw-checkbox';
    kmcAllBox.id = 'kmcWardAll';
    kmcAllBox.checked = !!kmcBuildingAllWards;
    kmcAllBox.addEventListener('change', function () {
      kmcBuildingAllWards = kmcAllBox.checked;
      if (kmcBuildingAllWards) {
        kmcEnabledBuildingWards = {};
        for (var w = 1; w <= KMC_WARD_COUNT; w++) {
          if (kmcWardBoxMap[w]) kmcWardBoxMap[w].checked = false;
        }
      } else if (Object.keys(kmcEnabledBuildingWards).length === 0) {
        // Keep "All" selected if no individual ward is ticked.
        kmcBuildingAllWards = true;
        kmcAllBox.checked = true;
      }
      saveKmcAutoState();
      if (kmcEnabledLayers.buildings) scheduleKmcViewportUpdate();
    });
    kmcAllItem.appendChild(kmcAllBox);
    kmcAllItem.appendChild(npwCreate('span', 'npw-ward-text', 'All'));
    kmcWardGrid.appendChild(kmcAllItem);

    for (var kmcWardNo = 1; kmcWardNo <= KMC_WARD_COUNT; kmcWardNo++) {
      (function (ward) {
        var item = npwCreate('label', 'npw-ward-item');
        item.title = 'Filter KMC Buildings to Ward ' + ward;
        var box = document.createElement('input');
        box.type = 'checkbox';
        box.className = 'npw-checkbox';
        box.id = 'kmcWard' + ward;
        box.checked = !kmcBuildingAllWards && !!kmcEnabledBuildingWards[ward];
        box.addEventListener('change', function () {
          if (box.checked) {
            kmcEnabledBuildingWards[ward] = true;
            kmcBuildingAllWards = false;
            kmcAllBox.checked = false;
          } else {
            delete kmcEnabledBuildingWards[ward];
            if (Object.keys(kmcEnabledBuildingWards).length === 0) {
              kmcBuildingAllWards = true;
              kmcAllBox.checked = true;
            }
          }
          saveKmcAutoState();
          if (kmcEnabledLayers.buildings) scheduleKmcViewportUpdate();
        });
        item.appendChild(box);
        item.appendChild(npwCreate('span', 'npw-ward-text', String(ward)));
        kmcWardGrid.appendChild(item);
        kmcWardBoxMap[ward] = box;
      })(kmcWardNo);
    }
    kmcBody.appendChild(kmcWardGrid);

    var kmcStatus = npwCreate('div', 'npw-status', 'Disabled');
    kmcStatus.id = 'kmcAutoStatus';
    kmcBody.appendChild(kmcStatus);

    npwButton(kmcBody, 'Clear KMC layers', 'Remove every KMC GIS layer from the map', 'danger')
      .addEventListener('click', function () {
        clearKmcLayers();
      });

    npwButton(kmcBody, 'Refresh KMC cache', 'Re-fetch cached KMC layers/tiles (keeps old cache if server is down)', 'primary')
      .addEventListener('click', function () {
        refreshKmcCache();
      });

    restoreKmcEnabledLayers();

    // --- "Nepal GIS Layers" - hierarchy viewport auto-loader ------------------
    // Same viewport model as the LMC ward card above, but the areas are discovered
    // from the published WME-Nepal-GIS-Layers manifests and outlines, so the coverage
    // is national and multilevel instead of a fixed ward list.
    var npGisCard = npwCard(layersPane, 'Nepal GIS Layers', {
      collapsible: true,
      storageKey: 'nepal-gis-layers',
    });
    npGisCard.id = 'NpGisGroup';
    var npGisBody = npGisCard.npwBody;

    npGisBody.appendChild(
      npwCreate(
        'div',
        'npw-status',
        'Loads the hierarchy inside the map view: dissolved province and district outlines, plus the municipality and ward polygons of every local unit, each from its own KML. Every level has its own zoom gate - tick a level to load it, and zoom in until it appears.'
      )
    );

    // Master switch for the whole group.
    var npGisMasterRow = npwCreate('div', 'npw-layer-item');
    var npGisMasterCheckbox = document.createElement('input');
    npGisMasterCheckbox.type = 'checkbox';
    npGisMasterCheckbox.className = 'npw-checkbox';
    npGisMasterCheckbox.id = 'npGisAutoToggle';
    npGisMasterCheckbox.checked = npGisEnabled;
    var npGisMasterLabel = npwCreate('label', 'npw-label', 'Auto-load layers in view');
    npGisMasterLabel.title =
      'Download and show every ticked level whose bounding box intersects the current viewport';
    npGisMasterLabel.addEventListener('click', function () {
      npGisMasterCheckbox.checked = !npGisMasterCheckbox.checked;
      npGisMasterCheckbox.dispatchEvent(new Event('change'));
    });
    npGisMasterRow.appendChild(npGisMasterCheckbox);
    npGisMasterRow.appendChild(npGisMasterLabel);
    npGisBody.appendChild(npGisMasterRow);

    // Hierarchy levels, drawn bottom -> top. The colour dot mirrors the per-level stroke
    // colour so the map is readable without hovering. Ward is the only level ticked by
    // default: the three outline levels are wide fills that would hide the map unasked.
    npGisBody.appendChild(npwCreate('span', 'npw-small-label', 'Levels:'));
    var npGisLevelRow = npwCreate('div', 'npw-level-row');
    npGisColorSwatchRefreshers = [];
    var npGisLevelSource = {
      province: 'one dissolved outline per province',
      district: 'one dissolved outline per district',
      municipality: 'one polygon per local unit, each from its own KML',
      ward: 'one polygon per ward, labelled with the ward name the KML carries',
    };
    NP_GIS_LEVELS.forEach(function (level) {
      // The item is a plain div and the checkbox row a nested <label>, so the colour picker
      // can sit BESIDE the label rather than inside it. A <label> that also wraps an
      // <input type="color"> gives the two controls an ambiguous association, and a click on
      // the swatch can toggle the level as well - keeping the picker outside avoids it.
      var levelItem = npwCreate('div', 'npw-level-item');
      var levelLabel = npwCreate('label', 'npw-level-label');
      var levelDot = npwCreate('span', 'npw-level-dot');
      // The dot shows the colour the level is ACTUALLY drawn in: its override, or the Style
      // Settings stroke colour it inherits while it has none.
      var levelDotColor = function () {
        return npGisLevelColors[level] || npGisStyleSettingsColor();
      };
      levelDot.style.backgroundColor = levelDotColor();
      var levelCheckbox = document.createElement('input');
      levelCheckbox.type = 'checkbox';
      levelCheckbox.className = 'npw-checkbox';
      levelCheckbox.id = 'npGisLevel' + level.charAt(0).toUpperCase() + level.slice(1);
      levelCheckbox.checked = !!npGisLevelsEnabled[level];
      levelCheckbox.addEventListener('change', function () {
        setNpGisLevelEnabled(level, levelCheckbox.checked);
      });
      // A colour picker per level, so the user controls the palette instead of living with
      // the hardcoded default. The dot next to the checkbox is the swatch: it follows the
      // picker, and the picker is a colour input the browser already themes.
      // The picker always shows a real colour: the override when there is one, otherwise the
      // Style Settings stroke colour it is inheriting - so the swatch never lies about what
      // is on the map.
      var levelColor = document.createElement('input');
      levelColor.type = 'color';
      levelColor.className = 'npw-color npw-level-color';
      levelColor.id = 'npGisColor' + level.charAt(0).toUpperCase() + level.slice(1);
      levelColor.value = levelDotColor();
      levelColor.title =
        'Colour for the ' +
        NP_GIS_LEVEL_LABEL[level] +
        ' layer. With no colour picked here, the Style Settings tab drives this level - pick one to override it.';
      levelColor.addEventListener('input', function () {
        levelDot.style.backgroundColor = levelColor.value;
        setNpGisLevelColor(level, levelColor.value);
      });
      // Reset: drop the override so the level follows the Style Settings tab again. The
      // picker is re-pointed at the inherited colour so the swatch keeps matching the map.
      var levelReset = npwCreate('button', 'npw-level-reset', '\u21BA');
      levelReset.type = 'button';
      levelReset.title =
        'Reset the ' + NP_GIS_LEVEL_LABEL[level] + ' colour to the Style Settings tab (removes this level\'s override)';
      levelReset.setAttribute('aria-label', levelReset.title);
      levelReset.addEventListener('click', function () {
        resetNpGisLevelColor(level);
        var inherited = npGisStyleSettingsColor();
        levelColor.value = inherited;
        levelDot.style.backgroundColor = inherited;
      });
      levelLabel.title =
        NP_GIS_LEVEL_LABEL[level] +
        ' — ' +
        (npGisLevelSource[level] || '') +
        '. Drawn in its colour swatch - set on the Settings tab (Style Settings, Stroke Color) or with this level\'s colour picker, which overrides it. Loaded from zoom ' +
        NP_GIS_LEVEL_MIN_ZOOM[level] +
        '+ (below that its layers are dropped again). Default label: ' +
        (NP_GIS_LEVEL_DEFAULT_LABEL[level] || 'the ward name the KML carries');
      levelLabel.appendChild(levelCheckbox);
      levelLabel.appendChild(levelDot);
      levelLabel.appendChild(npwCreate('span', 'npw-level-text', NP_GIS_LEVEL_LABEL[level]));
      levelItem.appendChild(levelLabel);
      levelItem.appendChild(levelColor);
      levelItem.appendChild(levelReset);
      // Re-point the swatch at the level's effective colour; run when the Layers tab is
      // shown, because the Style Settings stroke colour may have changed in the meantime.
      npGisColorSwatchRefreshers.push(function () {
        var shown = levelDotColor();
        levelColor.value = shown;
        levelDot.style.backgroundColor = shown;
      });
      npGisLevelRow.appendChild(levelItem);
    });
    npGisBody.appendChild(npGisLevelRow);

    // Off-screen cleanup toggle.
    var npGisRemoveRow = npwCreate('div', 'npw-layer-item');
    var npGisRemoveCheckbox = document.createElement('input');
    npGisRemoveCheckbox.type = 'checkbox';
    npGisRemoveCheckbox.className = 'npw-checkbox';
    npGisRemoveCheckbox.id = 'npGisAutoRemove';
    npGisRemoveCheckbox.checked = npGisAutoRemoveEnabled;
    var npGisRemoveLabel = npwCreate('label', 'npw-label', 'Auto-remove off-screen layers');
    npGisRemoveLabel.title =
      'Remove an auto-loaded ward once it is ' +
      Math.round(NP_GIS_EVICT_PADDING * 100) +
      '% of a viewport clear of the edges, after a ' +
      Math.round(NP_GIS_EVICT_GRACE_MS / 1000) +
      ' s grace period';
    npGisRemoveLabel.addEventListener('click', function () {
      npGisRemoveCheckbox.checked = !npGisRemoveCheckbox.checked;
      npGisRemoveCheckbox.dispatchEvent(new Event('change'));
    });
    npGisRemoveRow.appendChild(npGisRemoveCheckbox);
    npGisRemoveRow.appendChild(npGisRemoveLabel);
    npGisBody.appendChild(npGisRemoveRow);

    npGisMasterCheckbox.addEventListener('change', function () {
      setNpGisEnabled(npGisMasterCheckbox.checked);
    });
    npGisRemoveCheckbox.addEventListener('change', function () {
      setNpGisAutoRemoveEnabled(npGisRemoveCheckbox.checked);
    });

    var npGisStatus = npwCreate('div', 'npw-status', npGisEnabled ? 'Waiting for map…' : 'Disabled');
    npGisStatus.id = 'npGisStatus';
    npGisBody.appendChild(npGisStatus);

    npwButton(npGisBody, 'Clear Nepal GIS wards', 'Remove every automatically loaded Nepal GIS ward layer', 'danger')
      .addEventListener('click', function () {
        clearNpGisLayers();
      });

    npwButton(npGisBody, 'Refresh Nepal GIS cache', 'Re-fetch cached Nepal GIS boundaries (keeps old cache if server is down)', 'primary')
      .addEventListener('click', function () {
        refreshNpGisCache();
      });

    // --- "DoR Road Closures (CLOSED)" - a read-only icon overlay of the fully closed roads
    // the Department of Roads publishes. No viewport loading and no per-level zoom gates:
    // the country's CLOSED closures are a few hundred points, so the feed is fetched once
    // and drawn as one layer (see the closure section near findGeoJsonLayer).
    var closureCard = npwCard(layersPane, 'DoR Road Closures (CLOSED)', {
      collapsible: true,
      storageKey: 'dor-closures',
    });
    closureCard.id = 'ClosureGroup';
    var closureBody = closureCard.npwBody;

    closureBody.appendChild(
      npwCreate(
        'div',
        'npw-status',
        'Roads the Department of Roads reports as fully closed (closure_type CLOSED), from the ' +
          'navigate.dor.gov.np closure history. The markers appear from zoom ' +
          CLOSURE_MIN_ZOOM +
          ' upwards, so zoom in until they show, and click one for its details.'
      )
    );

    var closureRow = npwCreate('div', 'npw-layer-item');
    var closureCheckbox = document.createElement('input');
    closureCheckbox.type = 'checkbox';
    closureCheckbox.className = 'npw-checkbox';
    closureCheckbox.id = 'closureToggle';
    closureCheckbox.checked = closureEnabled;
    var closureLabel = npwCreate('label', 'npw-label', 'Show CLOSED road closures');
    closureLabel.title = 'Draw a red marker on every road the DoR reports as fully closed';
    // Deliberately no htmlFor: this click handler is the only toggle path, so clicking the
    // label cannot double-toggle the checkbox (same pattern as the other cards).
    closureLabel.addEventListener('click', function () {
      closureCheckbox.checked = !closureCheckbox.checked;
      closureCheckbox.dispatchEvent(new Event('change'));
    });
    closureRow.appendChild(closureCheckbox);
    closureRow.appendChild(closureLabel);
    closureBody.appendChild(closureRow);

    closureCheckbox.addEventListener('change', function () {
      setClosureLayerEnabled(closureCheckbox.checked);
    });

    var closureStatus = npwCreate('div', 'npw-status', closureEnabled ? 'Loading closures\u2026' : 'Hidden');
    closureStatus.id = 'closureStatus';
    closureBody.appendChild(closureStatus);

    npwButton(closureBody, 'Load / Refresh closures', 'Fetch the DoR closure feed again', 'primary')
      .addEventListener('click', function () {
        refreshClosureData();
      });

    // First draw, from the saved switch, and the hourly auto-refresh.
    startClosureFeedRefresh();
    if (closureEnabled) refreshClosureData();

    // --- "GalliMap 360 Street View" - nearest captured panorama for the map centre.
    // The token is the user's own and is stored in this browser only; Alt-clicking the
    // map fetches the capture nearest the clicked point instead.
    var galliCard = npwCard(layersPane, 'GalliMap 360\u00b0 Street View', {
      collapsible: true,
      storageKey: 'gallimap-streetview',
    });
    galliCard.id = 'GalliMapGroup';
    var galliBody = galliCard.npwBody;

    galliBody.appendChild(
      npwCreate(
        'div',
        'npw-status',
        'Shows the nearest GalliMap 360\u00b0 capture for the map centre. Requires a GalliMap access ' +
          'token (paste it below - it is kept only in this browser). Switch "Drop pin on map" on and ' +
          'Alt-click the map to move the lookup pin there; each Alt-click fetches once. A plain ' +
          'click is left untouched for normal WME editing. Double-click the map also looks up ' +
          'that point directly.'
      )
    );

    // Master switch for the whole feature. Off by default: with it off the card shows a
    // single checkbox, no pin is drawn, no map click is consumed and no request is made.
    // Everything below stays hidden until it is on.
    var galliEnableRow = npwCreate('div', 'npw-layer-item');
    var galliEnableCheckbox = document.createElement('input');
    galliEnableCheckbox.type = 'checkbox';
    galliEnableCheckbox.className = 'npw-checkbox';
    galliEnableCheckbox.id = 'galliMapEnableToggle';
    galliEnableCheckbox.checked = galliMapEnabled();
    var galliEnableLabel = npwCreate('label', 'npw-label', 'Enable GalliMap 360\u00b0');
    galliEnableLabel.title =
      'Master switch for the whole GalliMap feature. Off means no pin, no map-click ' +
      'lookups and no requests to GalliMap.';
    // Deliberately no htmlFor: this click handler is the only toggle path, so clicking the
    // label cannot double-toggle the checkbox (same pattern as the other cards).
    galliEnableLabel.addEventListener('click', function (e) {
      if (e.target === galliEnableCheckbox) return;
      galliEnableCheckbox.checked = !galliEnableCheckbox.checked;
      galliEnableCheckbox.dispatchEvent(new Event('change'));
    });
    galliEnableRow.appendChild(galliEnableCheckbox);
    galliEnableRow.appendChild(galliEnableLabel);
    galliBody.appendChild(galliEnableRow);

    // Everything that talks to GalliMap lives in here, so one switch hides it all.
    var galliControls = npwCreate('div', 'npw-galli-controls');
    galliBody.appendChild(galliControls);

    // Drop-pin switch. Off by default: with it off no marker is drawn and no map clicks
    // are consumed, so the script stays out of the way until asked for.
    var galliPinRow = npwCreate('div', 'npw-layer-item');
    var galliPinCheckbox = document.createElement('input');
    galliPinCheckbox.type = 'checkbox';
    galliPinCheckbox.className = 'npw-checkbox';
    galliPinCheckbox.id = 'galliMapPinToggle';
    galliPinCheckbox.checked = npwLoadString(GALLIMAP_PIN_ENABLED_KEY, null) === 'true';
    var galliPinLabel = npwCreate('label', 'npw-label', 'Drop pin on map (Alt-click)');
    galliPinLabel.title =
      'Alt-click the map to move the GalliMap pin and fetch the 360 capture nearest that point. ' +
      'A plain click is not affected. Each placement makes one request to GalliMap.';
    galliPinLabel.addEventListener('click', function (e) {
      if (e.target === galliPinCheckbox) return;
      galliPinCheckbox.checked = !galliPinCheckbox.checked;
      galliPinCheckbox.dispatchEvent(new Event('change'));
    });
    galliPinRow.appendChild(galliPinCheckbox);
    galliPinRow.appendChild(galliPinLabel);
    galliControls.appendChild(galliPinRow);

    galliPinCheckbox.addEventListener('change', async function () {
      var on = galliPinCheckbox.checked;
      npwSaveString(GALLIMAP_PIN_ENABLED_KEY, on ? 'true' : 'false');
      if (on) {
        var pos = galliMapPinCurrent() || (await wmeSDK.Map.getMapCenter()) || { lon: 85.324, lat: 27.717 };
        await galliMapPinSetPosition(pos);
        galliStatus.textContent = 'Pin placed. Alt-click the map to move it.';
        galliMapToast('info', 'GalliMap pin on - Alt-click the map to move it.');
      } else {
        await galliMapPinRemove();
        galliStatus.textContent = 'Pin off.';
      }
    });

    // Initial pin restore is handled once by applyGalliMapEnabled(galliMapEnabled()) below.

    var galliTokenInput = document.createElement('input');
    galliTokenInput.type = 'password';
    galliTokenInput.className = 'npw-input';
    galliTokenInput.id = 'galliMapToken';
    galliTokenInput.placeholder = 'GalliMap access token';
    galliTokenInput.value = galliMapToken();
    galliControls.appendChild(galliTokenInput);

    var galliRadiusInput = document.createElement('input');
    galliRadiusInput.type = 'number';
    galliRadiusInput.className = 'npw-input';
    galliRadiusInput.id = 'galliMapRadius';
    galliRadiusInput.min = '1';
    galliRadiusInput.value = String(galliMapRadius());
    galliRadiusInput.title = 'Search radius in metres passed to getnearestimage.';
    galliControls.appendChild(galliRadiusInput);

    var galliStatus = npwCreate('div', 'npw-status', '');
    galliStatus.id = 'galliMapStatus';
    galliControls.appendChild(galliStatus);

    var galliButtonRow = npwButtonRow(galliControls);
    npwButton(galliButtonRow, 'Show at map centre', 'Query GalliMap for the capture nearest the map centre', 'primary')
      .addEventListener('click', async function () {
        var center = await wmeSDK.Map.getMapCenter();
        if (!center) {
          galliStatus.textContent = 'Map centre not available yet.';
          galliMapToast('warning', 'Map centre not available yet - pan the map and try again.');
          return;
        }
        galliMapShowAt(center, galliStatus);
      });
    npwButton(galliButtonRow, 'Hide viewer', 'Close the GalliMap viewer and release its WebGL context', 'danger')
      .addEventListener('click', function () {
        hideGalliMap360Viewer();
        galliStatus.textContent = 'Hidden.';
      });

    galliTokenInput.addEventListener('change', function () {
      var saved = galliTokenInput.value.trim();
      npwSaveString(GALLIMAP_TOKEN_KEY, saved);
      galliStatus.textContent = saved ? 'Token saved.' : 'Token cleared.';
      galliMapToast(saved ? 'success' : 'info', saved ? 'GalliMap token saved.' : 'GalliMap token cleared.');
    });
    galliRadiusInput.addEventListener('change', function () {
      npwSaveString(GALLIMAP_RADIUS_KEY, galliRadiusInput.value);
    });

    // Applies the master switch: hides the controls, drops the pin and closes the viewer
    // when off; re-places the pin when on. Every lookup path also tests galliMapEnabled().
    async function applyGalliMapEnabled(enabled) {
      galliControls.style.display = enabled ? '' : 'none';
      if (enabled) {
        if (galliPinCheckbox.checked) {
          var pos = galliMapPinCurrent() || (await wmeSDK.Map.getMapCenter()) || { lon: 85.324, lat: 27.717 };
          await galliMapPinSetPosition(pos);
        }
        galliStatus.textContent = '';
        return;
      }
      await galliMapPinRemove();
      hideGalliMap360Viewer();
      galliStatus.textContent = 'GalliMap 360 is switched off.';
    }

    galliEnableCheckbox.addEventListener('change', function () {
      var on = galliEnableCheckbox.checked;
      npwSaveString(GALLIMAP_ENABLED_KEY, on ? 'true' : 'false');
      applyGalliMapEnabled(on);
      galliMapToast('info', on ? 'GalliMap 360 enabled.' : 'GalliMap 360 disabled.');
    });

    // First draw, from the saved master switch.
    applyGalliMapEnabled(galliMapEnabled());

    // GalliMap lookup at a clicked point. The SDK's SdkMouseEvent payload carries ONLY
    // { lat, lon, viewportX, viewportY, x, y } - there is no altKey/ctrlKey/shiftKey, so
    // the modifier must be read from the native event. An Alt-click (and a double-click,
    // so the lookup is reachable without a keyboard) triggers the lookup; a plain single
    // click still belongs to the WMS GetFeatureInfo handler above, which owns
    // wme-map-mouse-click.
    function galliMapClickWantsLookup(nativeEvent, evt) {
      if (nativeEvent && nativeEvent.altKey) return true;
      return !!(evt && evt.__galliDoubleClick);
    }
    var _galliLastClickAt = 0;
    wmeSDK.Events.on({
      eventName: 'wme-map-mouse-click',
      eventHandler: function (evt) {
        if (!evt || !galliMapEnabled() || !galliMapToken()) return;
        // The SDK event does not forward the mouse event, so read the modifier from the
        // DOM event that is dispatching right now (captured by the listener below).
        var native = window.__npwLastMapMouseEvent || null;
        var now = Date.now();
        evt.__galliDoubleClick = now - _galliLastClickAt < 350;
        _galliLastClickAt = now;

        // Pin mode: an Alt-click (not a plain click, not part of a double-click) MOVES the
        // pin and looks up that point once. Plain left-click is deliberately left alone so
        // it keeps its usual WME meaning (select a feature); the pin move is the one action
        // that needs a modifier. Deliberately one request per placement - fetching on
        // pointer-move would hammer the user's metered GalliMap token.
        if (galliPinCheckbox.checked && galliMapClickWantsLookup(native, evt) && !evt.__galliDoubleClick) {
          var point = { lon: evt.lon, lat: evt.lat };
          galliMapPinSetPosition(point);
          galliStatus.textContent =
            'Pin at ' + point.lat.toFixed(5) + ', ' + point.lon.toFixed(5) + ' - looking up\u2026';
          galliMapShowAt(point, galliStatus);
          return;
        }

        if (!galliMapClickWantsLookup(native, evt)) return;
        galliMapShowAt({ lon: evt.lon, lat: evt.lat }, galliStatus);
      },
    });

    // Clicking the pin itself re-opens its captured panorama (no re-fetch of the lookup -
    // the image is already cached against the same URL).
    wmeSDK.Events.on({
      eventName: 'wme-layer-feature-clicked',
      eventHandler: function (evt) {
        if (!evt || !galliMapEnabled() || evt.layerName !== GALLIMAP_PIN_LAYER) return;
        var pin = galliMapPinCurrent();
        if (!pin) return;
        galliMapShowAt(pin, galliStatus);
      },
    });

    // WME's map swallows mouse events before the SDK sees them, so capture the native
    // event at the document level (capture phase) purely to read its modifier state.
    document.addEventListener(
      'mousedown',
      function (e) {
        window.__npwLastMapMouseEvent = e;
      },
      true
    );

    fillWMSLayersSelectList();
    syncOpacityControlToSelection();
    refreshWmsShiftStatus();
    opacityRange.addEventListener('input', async function () {
      var target = selectedShiftTarget();
      if (!target) return;
      var value = Number(opacityRange.value) / 100;
      if (target.type === 'wms') {
        var layers = findWmsLayersForTarget(target.name);
        if (!layers.length) return;
        layers.forEach(function (layer) {
          layer.setOpacity(value);
        });
        opacityLabel.textContent = 'Layer transparency: ' + opacityRange.value + ' %';
      } else if (target.type === 'geojson') {
        try {
          await wmeSDK.Map.setLayerOpacity({ layerName: target.name, opacity: value });
          opacityLabel.textContent = 'Layer transparency: ' + opacityRange.value + ' %';
        } catch (e) {
          console.warn(scriptName + ': could not set opacity for ' + target.name, e);
        }
      }
    });
    WMSSelect.addEventListener('change', function () {
      syncOpacityControlToSelection();
      refreshWmsShiftStatus();
    });
    const applyZOrdering = setZOrdering(WMSLayerTogglers);
    applyZOrdering();
    const onMapLayerListChanged = function () {
      fillWMSLayersSelectList();
      syncOpacityControlToSelection();
      refreshWmsShiftStatus();
      applyZOrdering();
      refreshAllXyzLayerTransforms();
    };
    wmeSDK.Events.on({ eventName: 'wme-map-layer-added', eventHandler: onMapLayerListChanged });
    wmeSDK.Events.on({ eventName: 'wme-map-layer-removed', eventHandler: onMapLayerListChanged });
    wmeSDK.Events.on({
      eventName: 'wme-map-move-end',
      eventHandler: function () {
        applyZOrdering();
        refreshMapCenterLat();
        refreshAllXyzLayerTransforms();
        // Panning/zooming changes which wards are in view for the auto-loaders and which
        // features belong on the layers for the view window.
        scheduleLmcViewportUpdate();
        scheduleKmcViewportUpdate();
        scheduleNpGisViewportUpdate();
        scheduleFeatureWindowUpdate();
        // ...and which ward the selected segment now sits in.
        postalScheduleAddressCard();
      },
    });

    // --- DoR closures: click a marker for the closure's details. The SDK reports only the
    // feature id, so the record is looked up in the map built alongside the features -
    // which is also where the coordinates the popup is anchored to come from.
    wmeSDK.Events.on({
      eventName: 'wme-layer-feature-clicked',
      eventHandler: function (evt) {
        if (!evt) return;
        if (evt.layerName === CLOSURE_LAYER_NAME) {
          var record = closureRecordForFeature(evt.featureId);
          if (!record) return;
          showWMSPopupAtPixel(
            { lon: Number(record.longitude), lat: Number(record.latitude) },
            closurePopupHtml(record)
          );
          return;
        }
        if (evt.layerName === 'KMC_Buildings') {
          kmcLookupBuildingByFeature(evt.featureId);
        }
      },
    });
  }

  // Fill the ONE dropdown the shared shift pad works on: the WMS layers currently on
  // the map, plus every loaded GeoJSON layer (loaded in the "Layers" tab), grouped.
  // The option value carries the kind - "wms:<toggler key>" / "geojson:<layer name>" -
  // which is how the pad knows which of the two shift engines to drive
  // (see selectedShiftTarget / wmsTogglersOnMap / findWmsLayersForTarget).
  function fillWMSLayersSelectList() {
    const select = document.getElementById('WMSLayersSelect');
    if (!select) return;
    const value = select.value;
    select.innerHTML = '';

    const wmsGroup = document.createElement('optgroup');
    wmsGroup.label = 'WMS layers';
    wmsTogglersOnMap().forEach((entry) => {
      const option = document.createElement('option');
      option.value = 'wms:' + entry.key;
      option.textContent = entry.toggler.layerName;
      wmsGroup.appendChild(option);
    });
    select.appendChild(wmsGroup);

    const geoJsonGroup = document.createElement('optgroup');
    geoJsonGroup.label = 'GeoJSON layers';
    loadedGeoJSONLayers.forEach((info) => {
      const option = document.createElement('option');
      option.value = 'geojson:' + info.name;
      option.textContent = info.name;
      geoJsonGroup.appendChild(option);
    });
    select.appendChild(geoJsonGroup);

    // Keep the current selection while that layer still exists; otherwise fall back to
    // the first entry, because assigning a value that is no longer an option would
    // leave the dropdown blank.
    if (value && select.querySelector('option[value="' + value + '"]')) {
      select.value = value;
    } else if (select.options.length) {
      select.selectedIndex = 0;
    }
  }

  /* ------------------------------------------------------------------
     HTTP-only WMS support (mixed-content workaround)
     Some Nepali WMS servers (e.g. gis.dmgnepal.gov.np:8080) are only
     reachable over plain HTTP. WME runs on HTTPS, so the browser blocks
     those tile <img> requests as mixed content and the layer stays empty.
     Such tiles are fetched with GM_xmlhttpRequest (privileged, exempt from
     mixed-content rules) and handed to OpenLayers as blob: URLs instead
     (WME's CSP allows blob: for images).
     ------------------------------------------------------------------ */
  var HTTP_TILE_CACHE_LIMIT = 400;
  var TRANSPARENT_TILE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  var httpTileBlobCache = {}; // tile URL -> blob URL
  var httpTileCacheOrder = []; // FIFO order, used for cache eviction
  var httpTilePendingCallbacks = {}; // tile URL -> pending callbacks (request de-duplication)
  var httpTileProxyPatchInstalled = false;

  function isHttpUrl(url) {
    return typeof url === 'string' && url.slice(0, 7).toLowerCase() === 'http://';
  }

  function cacheHttpTileBlob(url, blobUrl) {
    if (httpTileBlobCache[url]) return;
    httpTileBlobCache[url] = blobUrl;
    httpTileCacheOrder.push(url);
    while (httpTileCacheOrder.length > HTTP_TILE_CACHE_LIMIT) {
      var expiredUrl = httpTileCacheOrder.shift();
      var expiredBlobUrl = httpTileBlobCache[expiredUrl];
      delete httpTileBlobCache[expiredUrl];
      // Revoking only prevents *new* loads of that URL, already decoded tiles stay visible.
      if (expiredBlobUrl) {
        try {
          URL.revokeObjectURL(expiredBlobUrl);
        } catch (e) {}
      }
    }
  }

  // Fetches one plain-HTTP tile through GM_xmlhttpRequest and hands back a blob: URL.
  //
  // Callback-based, not a promise, because its caller is OpenLayers' own renderTile path
  // (getURLasync), which expects a node-style callback.
  //
  // REQUESTS ARE DE-DUPLICATED per URL. A tile grid asks for the same tile from several code
  // paths, and the pending queue holds every callback until the single in-flight request
  // settles - then they all get the same blob URL (or the same error). A tile already in the
  // cache is answered synchronously. Every callback is invoked in its own try/catch, so one
  // bad consumer cannot strand the others.
  //
  // `error` is non-null only on failure; on success the URL is passed as the first argument.
  //
  // @param {string} url the http:// tile URL
  // @param {Function} callback callback(blobUrl, error)
  function fetchHttpTile(url, callback) {
    if (httpTileBlobCache[url]) {
      callback(httpTileBlobCache[url], null);
      return;
    }
    if (httpTilePendingCallbacks[url]) {
      httpTilePendingCallbacks[url].push(callback);
      return;
    }
    httpTilePendingCallbacks[url] = [callback];

    function settle(blobUrl, error) {
      var callbacks = httpTilePendingCallbacks[url] || [];
      delete httpTilePendingCallbacks[url];
      if (blobUrl) {
        cacheHttpTileBlob(url, blobUrl);
      }
      callbacks.forEach(function (cb) {
        try {
          cb(blobUrl, error);
        } catch (e) {
          console.error(scriptName + ': tile proxy callback failed for ' + url, e);
        }
      });
    }

    GM_xmlhttpRequest({
      method: 'GET',
      url: url,
      responseType: 'arraybuffer',
      timeout: 30000,
      onload: function (response) {
        var data = response.response;
        var isEmpty = !data || (data instanceof ArrayBuffer ? data.byteLength === 0 : data.size === 0);
        if (response.status >= 200 && response.status < 300 && !isEmpty) {
          var blob = data instanceof Blob ? data : new Blob([data], { type: 'image/png' });
          settle(URL.createObjectURL(blob), null);
        } else {
          settle(null, new Error('HTTP ' + response.status));
        }
      },
      onerror: function () {
        settle(null, new Error('network error'));
      },
      ontimeout: function () {
        settle(null, new Error('request timeout'));
      },
    });
  }

  // Safety net: intercept the last step before OpenLayers assigns an image src.
  // Only layers flagged with _httpTileProxy are touched.
  function patchTileImageSetImgSrc() {
    if (httpTileProxyPatchInstalled) return;
    if (!OL || !OL.Tile || !OL.Tile.Image || !OL.Tile.Image.prototype) return;
    var originalSetImgSrc = OL.Tile.Image.prototype.setImgSrc;
    if (typeof originalSetImgSrc !== 'function') return;
    httpTileProxyPatchInstalled = true;
    OL.Tile.Image.prototype.setImgSrc = function (url) {
      var layer = this.layer;
      if (!url || !layer || !layer._httpTileProxy || !isHttpUrl(url)) {
        return originalSetImgSrc.apply(this, arguments);
      }
      var self = this;
      var imgDiv = this.imgDiv;
      fetchHttpTile(url, function (blobUrl) {
        // The tile may have been cleared or redrawn while the request was in flight.
        if (!blobUrl || !imgDiv || self.imgDiv !== imgDiv) return;
        originalSetImgSrc.call(self, blobUrl);
      });
    };
  }

  // Route all tile requests of an HTTP-only service through GM_xmlhttpRequest
  function enableHttpTileProxy(layer) {
    if (!layer || layer._httpTileProxy) return;
    layer._httpTileProxy = true;
    // Preferred path: OpenLayers.Tile.Image.renderTile() asks for the tile URL
    // asynchronously when layer.async is set, so blob URLs become the tile URL.
    layer.async = true;
    layer.getURLasync = function (bounds, callback, tile) {
      var url = this.getURL(bounds);
      if (!isHttpUrl(url)) {
        callback.call(tile, url);
        return;
      }
      fetchHttpTile(url, function (blobUrl, error) {
        if (blobUrl) {
          callback.call(tile, blobUrl);
        } else {
          console.warn(scriptName + ': could not fetch WMS tile ' + url + ' (' + (error && error.message) + '), showing empty tile.');
          callback.call(tile, TRANSPARENT_TILE);
        }
      });
    };
    patchTileImageSetImgSrc();
  }

  function addNewLayer(id, service, serviceLayers, zIndex = 0, opacity = 1) {
    var newLayer = {};
    newLayer.serviceType = service.type;
    // Some WMS call sites pass a CQL filter string in the 4th argument instead of a numeric zIndex.
    var cqlFilter = typeof zIndex === 'string' ? zIndex : undefined;
    var numericZIndex = typeof zIndex === 'number' ? zIndex : 0;
    if (service.type === 'XYZ' && numericZIndex === 0) {
      newLayer.zIndex = ZIndexes.base;
    } else {
      newLayer.zIndex = numericZIndex === 0 ? ZIndexes.popup : numericZIndex;
    }
    switch (service.type) {
      case 'WMS':
        // Debug log for WMS request URL and filter
        if (cqlFilter && cqlFilter.includes("road_class='")) {
          console.log('[WMS DEBUG] Creating WMS Layer:', id);
          console.log('[WMS DEBUG] Service URL:', service.url);
          console.log('[WMS DEBUG] Layers:', serviceLayers);
          console.log('[WMS DEBUG] Filter:', cqlFilter);
        }
        newLayer.layer = new OL.Layer.WMS(
          id,
          service.url,
          {
            layers: serviceLayers,
            transparent: 'true',
            format: 'image/png',
            version: service.version || '1.3.0', // Use service.version if provided, else default to 1.3.0 use WMS 1.3.0 + EPSG:3857
            CQL_FILTER: cqlFilter,
          },
          {
            opacity: opacity,
            tileSize: WMSLayersTechSource.tileSizeG || new OL.Size(256, 256), // Use service-defined tile size if available
            isBaseLayer: false,
            visibility: false,
            transitionEffect: 'resize',
            attribution: service.attribution,
            projection: new OL.Projection('EPSG:3857'), //alternativa defaultní EPSG:900913
          }
        );
        break;
      case 'WMS_4326':
        newLayer.layer = new OL.Layer.WMS(
          id,
          service.url,
          {
            layers: serviceLayers,
            transparent: 'true',
            format: 'image/png',
            version: service.version || '1.1.1', //use WMS 1.1.1 + EPSG:4326
            CQL_FILTER: cqlFilter,
          },
          {
            opacity: opacity,
            tileSize: WMSLayersTechSource.tileSizeG || new OL.Size(256, 256), // Use service-defined tile size if available
            isBaseLayer: false,
            visibility: false,
            transitionEffect: 'resize',
            attribution: service.attribution,
            epsg4326: new OL.Projection('EPSG:4326'),
            getURL: getUrl4326,
            getFullRequestString: getFullRequestString4326,
          }
        );
        break;
      case 'XYZ':
        newLayer.layer = new OL.Layer.XYZ(id, service.url, {
          sphericalMercator: true,
          isBaseLayer: false,
          visibility: false,
          buffer: 1,
          RESOLUTION_PROPERTIES: {},
          resolutions: WMSLayersTechSource.resolutions,
          serverResolutions: WMSLayersTechSource.resolutions.slice(0, 'maxZoom' in service && service.maxZoom > 0 ? service.maxZoom : 23),
          transitionEffect: 'resize',
          attribution: service.attribution,
        });
        break;
      default:
        newLayer.layer = null;
    }
    if (newLayer.layer) {
      var serviceUrls = Array.isArray(service.url) ? service.url : [service.url];
      if (serviceUrls.some(isHttpUrl)) {
        console.log(scriptName + ': "' + id + '" is served over plain HTTP, enabling tile proxy.');
        enableHttpTileProxy(newLayer.layer);
      }
    }
    return newLayer;
  }
  /*For GeoServer WMS:

WMS 1.1.1 prefers coordinates in EPSG:4326 (longitude, latitude order).
WMS 1.3.0 uses EPSG:4326 (latitude, longitude order) and supports EPSG:3857 (Web Mercator) natively.
Recommendations:

If your client expects (longitude, latitude) order, use WMS 1.1.1 with EPSG:4326.
If your client expects (latitude, longitude) order or uses web maps (Google, OSM), use WMS 1.3.0 with EPSG:3857.
Summary:

For web mapping (slippy maps), use WMS 1.3.0 + EPSG:3857.
For GIS tools or legacy clients, use WMS 1.1.1 + EPSG:4326.*/

  /* ==================================================================
     SIDEBAR UI - pattern and theming borrowed from "Croatian WMS layers"
     (https://greasyfork.org/en/scripts/519676-croatian-wms-layers, author JS55CT).

     Instead of one layer-switcher checkbox per layer, a SINGLE master checkbox
     is registered with wmeSDK.LayerSwitcher and every layer lives in the custom
     sidebar tab, grouped into category cards with a per-category opacity slider
     and one checkbox per layer.

     A layer is visible only when its sidebar checkbox is on AND the master
     checkbox in WME's layer switcher is on.

     The panel is styled through WME's own CSS custom properties
     (--content_default, --background_default, --hairline, --primary,
     --content_p1, --content_p2), so it follows the editor theme (including dark
     mode) instead of hard-coding colours.
     ================================================================== */
  var WMS_MASTER_STORAGE_KEY = '_wme_nepali_wms_master';
  var WMS_CATEGORY_OPACITY_STORAGE_KEY = '_wme_nepali_wms_opacity';
  var WMS_COLLAPSED_STORAGE_KEY = '_wme_nepali_wms_collapsed';
  var WMS_SUBTAB_STORAGE_KEY = '_wme_nepali_wms_subtab';
  var WMS_LAYER_OFFSETS_STORAGE_KEY = '_wme_nepali_wms_layer_offsets';
  var GEOJSON_LAYER_OFFSETS_STORAGE_KEY = '_wme_nepali_geojson_offsets';
  var masterLayerToggleOn = true;

  // Panel stylesheet. The crimson accent (#DC143C = Nepal crimson) is used for
  // the header gradient and the control accents.
  function injectWmsPanelStyles() {
    if (document.getElementById('npw-panel-styles')) return;
    var style = document.createElement('style');
    style.id = 'npw-panel-styles';
    style.textContent = [
      '.npw-panel { box-sizing: border-box; padding: 4px; font-family: inherit; font-size: 11px; line-height: 1.45; color: var(--content_default, #333); }',
      // Sub-tab bar under the gradient header: a segmented control (Layers / Shifting /
      // Settings). The active segment is filled, the others just show their label.
      '.npw-tabs { display: flex; gap: 4px; margin: 0 0 8px; padding: 3px; border: 1px solid var(--hairline, #ddd); border-radius: 8px; background: var(--background_default, #fff); }',
      // Compound selectors so these rules beat WME's own global button styling.
      '.npw-tabs > button.npw-tab { flex: 1 1 0; min-width: 0; box-sizing: border-box; padding: 6px 4px; border: none; border-radius: 6px; background: transparent; color: var(--content_p1, #333); font-family: inherit; font-size: 10px; font-weight: 700; letter-spacing: 0.4px; text-transform: uppercase; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; appearance: none; -webkit-appearance: none; transition: background-color 0.15s, color 0.15s; }',
      '.npw-tabs > button.npw-tab:hover { background: rgba(127, 127, 127, 0.18); }',
      '.npw-tabs > button.npw-tab:focus-visible { outline: 2px solid var(--primary, #DC143C); outline-offset: 1px; }',
      '.npw-tabs > button.npw-tab.npw-tab-active { background: #0066cc; color: #fff; }',
      '.npw-tabs > button.npw-tab.npw-tab-active:hover { background: #0052a3; }',
      '.npw-tab-pane[hidden] { display: none; }',
      '.npw-header { display: flex; justify-content: space-between; align-items: center; gap: 6px; padding: 6px 8px; margin-bottom: 8px; border-radius: 6px; background: linear-gradient(135deg, #DC143C, #7d0b22); color: #fff; }',
      '.npw-header .npw-title { color: #fff; font-size: 12px; font-weight: 700; letter-spacing: 0.3px; text-decoration: none; }',
      '.npw-header .npw-title:hover { text-decoration: underline; }',
      '.npw-header .npw-version { font-size: 9px; font-weight: 500; opacity: 0.85; }',
      '.npw-card { padding: 6px 8px; margin-bottom: 6px; border: 1px solid var(--hairline, #ddd); border-radius: 6px; background: var(--background_default, #fff); }',
      '.npw-card-title { display: flex; align-items: center; gap: 6px; padding-bottom: 3px; margin-bottom: 6px; border-bottom: 1px solid var(--hairline, #ddd); font-size: 9px; font-weight: 700; letter-spacing: 0.6px; text-transform: uppercase; color: var(--primary, #DC143C); }',
      '.npw-card-title-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.npw-card-count { flex: none; font-size: 9px; font-weight: 600; opacity: 0.75; }',
      '.npw-caret { flex: none; width: 8px; text-align: center; font-size: 9px; line-height: 1; }',
      '.npw-card-title-clickable { cursor: pointer; user-select: none; }',
      '.npw-card-title-clickable:hover .npw-card-title-text { text-decoration: underline; }',
      '.npw-card-title-clickable:focus-visible { outline: 2px solid var(--primary, #DC143C); outline-offset: 2px; border-radius: 3px; }',
      '.npw-card.npw-collapsed .npw-card-title { margin-bottom: 0; }',
      '.npw-card-body.npw-collapsed { display: none; }',
      '.npw-row { display: flex; align-items: center; gap: 6px; margin: 4px 0; }',
      '.npw-layer-item { display: flex; align-items: center; gap: 8px; min-height: 18px; margin: 0 0 4px; }',
      '.npw-layer-item:last-child { margin-bottom: 0; }',
      '.npw-layer-item > input.npw-checkbox { display: inline-block; flex: 0 0 auto; box-sizing: border-box; width: 14px !important; height: 14px !important; min-width: 14px; margin: 0 !important; padding: 0 !important; vertical-align: middle; align-self: center; cursor: pointer; accent-color: var(--primary, #DC143C); }',
      '.npw-layer-item > label.npw-label { display: flex; align-items: center; flex: 1 1 auto; box-sizing: border-box; min-width: 0; margin: 0; padding: 0; font-size: 10px; line-height: 1.3; cursor: pointer; user-select: none; color: var(--content_p1, #333); }',
      '.npw-opacity-row { display: flex; align-items: center; gap: 6px; margin: 2px 0 6px; }',
      '.npw-opacity-label { min-width: 48px; font-size: 9px; font-weight: 600; color: var(--content_p2, #666); }',
      '.npw-opacity-value { min-width: 28px; text-align: right; font-size: 9px; color: var(--content_p2, #666); }',
      '.npw-opacity-slider { flex: 1; height: 4px; border-radius: 2px; outline: none; cursor: pointer; background: linear-gradient(to right, #ddd 0%, #999 100%); -webkit-appearance: none; appearance: none; }',
      '.npw-opacity-slider::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; border-radius: 50%; background: var(--primary, #DC143C); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3); cursor: pointer; }',
      '.npw-opacity-slider::-moz-range-thumb { width: 12px; height: 12px; border: none; border-radius: 50%; background: var(--primary, #DC143C); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3); cursor: pointer; }',
      '.npw-btn { display: block; box-sizing: border-box; width: 100%; padding: 7px 12px; margin: 0 0 4px 0; border: none; border-radius: 6px; font-family: inherit; font-size: 12px; font-weight: 600; line-height: 1.2; text-align: center; color: #fff; cursor: pointer; transition: background-color 0.2s; }',
      '.npw-btn:disabled { opacity: 0.5; cursor: not-allowed; }',
      '.npw-btn-primary { background-color: #8BC34A; }',
      '.npw-btn-primary:hover:not(:disabled) { background-color: #689F38; }',
      '.npw-btn-danger { background-color: #E57373; }',
      '.npw-btn-danger:hover:not(:disabled) { background-color: #D32F2F; }',
      '.npw-btn-neutral { background-color: #0066cc; }',
      '.npw-btn-neutral:hover:not(:disabled) { background-color: #0052a3; }',
      '.npw-btn-accent { background-color: #DC143C; }',
      '.npw-btn-accent:hover:not(:disabled) { background-color: #7d0b22; }',
      '.npw-btn-sm { padding: 4px 0; margin-bottom: 0; font-size: 13px; line-height: 1; }',
      '.npw-btn-row { display: flex; gap: 6px; }',
      '.npw-btn-row > .npw-btn { flex: 1; min-width: 0; }',
      '.npw-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3px; margin-bottom: 6px; }',
      '.npw-select, .npw-input { box-sizing: border-box; width: 100%; padding: 4px; margin-bottom: 6px; border: 1px solid var(--hairline, #ccc); border-radius: 4px; background: var(--background_default, #fff); color: var(--content_default, #333); font-size: 11px; }',
      '.npw-small-label { display: block; margin-bottom: 3px; font-size: 10px; color: var(--content_p2, #666); }',
      '.npw-status { margin-top: 8px; font-size: 11px; font-style: italic; color: var(--content_p2, #666); }',
      '.npw-field-row { display: flex; align-items: center; gap: 6px; margin: 4px 0; }',
      '.npw-field-label { flex: 0 0 auto; min-width: 72px; font-size: 10px; color: var(--content_p2, #666); }',
      // Compound/native-element selectors + !important: WME's global control styles
      // outrank a plain class (same gotcha as the layer checkboxes).
      '.npw-field-row > input.npw-color { flex: 0 0 auto; width: 34px !important; height: 22px !important; padding: 0 2px !important; margin: 0 !important; border: 1px solid var(--hairline, #ccc); border-radius: 4px; background: var(--background_default, #fff); cursor: pointer; }',
      '.npw-field-row > input.npw-color:disabled { opacity: 0.35; cursor: not-allowed; }',
      '.npw-field-row > input.npw-number { flex: 0 0 auto; width: 52px !important; padding: 3px 4px !important; margin: 0 !important; border: 1px solid var(--hairline, #ccc); border-radius: 4px; background: var(--background_default, #fff); color: var(--content_default, #333); font-size: 11px; }',
      '.npw-field-row > input.npw-number:disabled { opacity: 0.35; cursor: not-allowed; }',
      '.npw-field-row > input.npw-opacity-slider { flex: 1 1 auto; min-width: 0; margin: 0 !important; }',
      '.npw-field-toggle { display: inline-flex; align-items: center; gap: 4px; margin: 0 0 0 auto; font-size: 10px; color: var(--content_p1, #333); cursor: pointer; user-select: none; white-space: nowrap; }',
      '.npw-field-toggle > input.npw-checkbox { flex: 0 0 auto; width: 13px !important; height: 13px !important; min-width: 13px; margin: 0 !important; padding: 0 !important; cursor: pointer; accent-color: var(--primary, #DC143C); }',
      '.npw-field-toggle.npw-disabled { opacity: 0.5; cursor: default; }',
      '.npw-radio-row { display: flex; align-items: center; gap: 6px; margin: 4px 0; flex-wrap: wrap; }',
      '.npw-radio-options { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; flex: 1 1 auto; }',
      '.npw-radio-option { display: inline-flex; align-items: center; gap: 4px; margin: 0; font-size: 10px; color: var(--content_p1, #333); cursor: pointer; white-space: nowrap; }',
      '.npw-radio-option > input[type="radio"] { flex: 0 0 auto; width: 13px !important; height: 13px !important; margin: 0 !important; padding: 0 !important; cursor: pointer; accent-color: var(--primary, #DC143C); }',
      // Ward grid of the "Lalitpur HN Address Wards" card.
      '.npw-ward-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 2px 6px; margin: 4px 0 6px; }',
      '.npw-ward-item { display: flex; align-items: center; gap: 4px; margin: 0; font-size: 10px; color: var(--content_p1, #333); cursor: pointer; user-select: none; }',
      '.npw-ward-item > input.npw-checkbox { flex: 0 0 auto; width: 13px !important; height: 13px !important; min-width: 13px; margin: 0 !important; padding: 0 !important; cursor: pointer; accent-color: var(--primary, #DC143C); }',
      '.npw-ward-text { line-height: 1.3; }',
      // Hierarchy-level row of the "Nepal GIS Layers" card. Same native-control gotcha as
      // the ward grid, so the checkbox is targeted as a compound selector.
      '.npw-level-row { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; margin: 4px 0 6px; }',
      '.npw-level-item { display: inline-flex; align-items: center; gap: 4px; margin: 0; }',
      '.npw-level-label { display: inline-flex; align-items: center; gap: 4px; margin: 0; font-size: 10px; color: var(--content_p1, #333); cursor: pointer; user-select: none; white-space: nowrap; }',
      '.npw-level-label > input.npw-checkbox { flex: 0 0 auto; width: 13px !important; height: 13px !important; min-width: 13px; margin: 0 !important; padding: 0 !important; cursor: pointer; accent-color: var(--primary, #DC143C); }',
      '.npw-level-dot { flex: 0 0 auto; box-sizing: border-box; width: 8px; height: 8px; border: 1px solid rgba(0, 0, 0, 0.35); border-radius: 2px; }',
      '.npw-level-text { line-height: 1.3; }',
      // Per-level colour picker on the Nepal GIS card: a small swatch sized to sit inline
      // with the checkbox and dot. Compound selector to outrank WME's own input styling.
      '.npw-level-item > input.npw-level-color { flex: 0 0 auto; width: 16px !important; height: 14px !important; min-width: 16px; padding: 0 !important; margin: 0 !important; border: 1px solid var(--hairline, #ccc); border-radius: 3px; background: none; cursor: pointer; }',
      // Per-level "reset to Style Settings" control: a small flat button so it reads as a
      // sibling of the swatch, not a full-width .npw-btn.
      '.npw-level-item > button.npw-level-reset { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 14px; min-width: 0; padding: 0; margin: 0; border: 1px solid var(--hairline, #ccc); border-radius: 3px; background: var(--surface_variant, rgba(127, 127, 127, 0.12)); color: var(--content_p1, #333); font-size: 10px; line-height: 1; cursor: pointer; }',
      '.npw-level-item > button.npw-level-reset:hover { background: var(--surface_default, rgba(127, 127, 127, 0.24)); }',
      // Attribute list of the Style Settings label-field picker.
      '.npw-attr-list { max-height: 132px; overflow-y: auto; margin: 2px 0 6px; padding: 3px 5px; border: 1px solid var(--hairline, #ccc); border-radius: 4px; background: rgba(127, 127, 127, 0.07); font-size: 10px; }',
      '.npw-attr-row { display: flex; gap: 6px; padding: 1px 0; }',
      '.npw-attr-key { flex: 0 0 42%; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--content_p1, #333); }',
      '.npw-attr-value { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--content_p2, #666); }',
      '.npw-attr-empty { font-style: italic; color: var(--content_p2, #666); }',
      // Postal address card inside WME's segment edit panel. Unscoped on purpose: it is
      // injected into WME's panel, not into our own .npw-panel.
      '.npw-address-card { box-sizing: border-box; margin: 6px 0; padding: 3px 6px; border: 1px solid var(--hairline, #ccc); border-left: 3px solid var(--primary, #DC143C); border-radius: 4px; background: rgba(220, 20, 60, 0.05); font-family: inherit; font-size: 11px; line-height: 1.35; color: var(--content_default, #333); }',
      '.npw-address-row { display: flex; align-items: center; gap: 6px; }',
      '.npw-address-icon { flex: 0 0 auto; display: inline-flex; align-items: center; color: var(--primary, #DC143C); }',
      '.npw-address-icon > svg { display: block; }',
      '.npw-address-value { flex: 1 1 auto; min-width: 0; font-weight: 600; word-break: break-word; }',
      // The copy / description buttons are ICONS, so they are a fixed square rather than the
      // full-width text button .npw-btn defaults to. Beats ".npw-btn { width: 100% }" on
      // specificity, so no !important is needed; the svg is centred by the flex layout.
      '.npw-address-row > button.npw-address-copy { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 20px; min-width: 0; height: 20px; padding: 0; margin: 0; border-radius: 3px; line-height: 1; }',
      '.npw-address-row > button.npw-address-copy > svg { display: block; }',
      '.npw-address-warn { margin-top: 2px; font-size: 9px; line-height: 1.3; color: #b26a00; }',
      '.npw-split { display: flex; gap: 8px; }',
      '.npw-split > div { flex: 1; }',
    ].join('\n');
    document.head.appendChild(style);
  }

  /* --------------------------- small DOM helpers --------------------------- */
  function npwCreate(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = text;
    return el;
  }

  // Remembered sub-tab (Layers / Shifting / Settings), so reopening WME returns the
  // user to the tab they were on.
  function loadSubTab() {
    return npwLoadString(WMS_SUBTAB_STORAGE_KEY, null);
  }

  function saveSubTab(id) {
    npwSaveString(WMS_SUBTAB_STORAGE_KEY, id);
  }

  // Sub-tab bar (the segmented control below the panel header). Each entry of `tabs`
  // is { id, label, title }; a pane per tab is created and returned so the caller can
  // fill it. Only the pane of the active tab is visible.
  function npwTabs(host, tabs) {
    var bar = npwCreate('div', 'npw-tabs');
    bar.setAttribute('role', 'tablist');
    var panesHost = npwCreate('div', 'npw-tab-panes');
    var buttons = {};
    var panes = {};

    var show = function (id) {
      if (!panes[id]) return;
      tabs.forEach(function (tab) {
        var isActive = tab.id === id;
        panes[tab.id].hidden = !isActive;
        buttons[tab.id].classList.toggle('npw-tab-active', isActive);
        buttons[tab.id].setAttribute('aria-selected', isActive ? 'true' : 'false');
        buttons[tab.id].tabIndex = isActive ? 0 : -1;
        // Optional per-tab hook, used by a pane whose content is built from state that
        // changes behind its back (see the Settings tab's label-field picker).
        if (isActive && typeof tab.onShow === 'function') {
          try {
            tab.onShow();
          } catch (e) {
            console.warn(scriptName + ': tab onShow hook failed for ' + tab.id, e);
          }
        }
      });
      saveSubTab(id);
    };

    tabs.forEach(function (tab) {
      var btn = npwCreate('button', 'npw-tab', tab.label);
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-controls', 'npw-tabpane-' + tab.id);
      if (tab.title) btn.title = tab.title;
      btn.addEventListener('click', function () {
        show(tab.id);
      });
      bar.appendChild(btn);
      buttons[tab.id] = btn;
    });

    tabs.forEach(function (tab) {
      var pane = npwCreate('div', 'npw-tab-pane');
      pane.id = 'npw-tabpane-' + tab.id;
      pane.setAttribute('role', 'tabpanel');
      pane.hidden = true;
      panesHost.appendChild(pane);
      panes[tab.id] = pane;
    });

    host.appendChild(bar);
    host.appendChild(panesHost);

    var saved = loadSubTab();
    show(saved && panes[saved] ? saved : tabs[0].id);

    return { bar: bar, buttons: buttons, panes: panes, show: show };
  }

  // Collapsed/expanded state of the panel cards, kept in one localStorage object so a
  // new card only needs a storageKey (a layer group name today, a provider section -
  // Django, ... - tomorrow).
  function loadCollapsedState(storageKey) {
    var stored = npwLoadEntry(WMS_COLLAPSED_STORAGE_KEY, storageKey, null);
    return typeof stored === 'boolean' ? stored : null;
  }

  function saveCollapsedState(storageKey, collapsed) {
    npwSaveEntry(WMS_COLLAPSED_STORAGE_KEY, storageKey, collapsed);
  }

  // A card is the panel's building block: an optional uppercase title bar plus a
  // content area. Content goes into `card.npwBody`, which is the element
  // `options.collapsible` folds away; the state is remembered per `options.storageKey`.
  // The layer-group cards use this, and any provider card added later can opt in the
  // same way. The title bar is a button-like element (click or Enter/Space).
  function npwCard(host, title, options) {
    options = options || {};
    var card = npwCreate('div', 'npw-card');
    var body = npwCreate('div', 'npw-card-body');
    card.npwBody = body;

    if (title) {
      var titleBar = npwCreate('div', 'npw-card-title');
      titleBar.appendChild(npwCreate('span', 'npw-card-title-text', title));
      card.appendChild(titleBar);

      if (options.collapsible) {
        var caret = npwCreate('span', 'npw-caret', '\u25BE');
        titleBar.appendChild(caret);
        titleBar.classList.add('npw-card-title-clickable');
        titleBar.setAttribute('role', 'button');
        titleBar.tabIndex = 0;
        titleBar.title = 'Click to collapse / expand this group';

        var applyCollapsed = function (collapsed) {
          card.classList.toggle('npw-collapsed', collapsed);
          body.classList.toggle('npw-collapsed', collapsed);
          caret.textContent = collapsed ? '\u25B8' : '\u25BE';
          titleBar.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        };
        var toggleCollapsed = function () {
          var collapsed = !card.classList.contains('npw-collapsed');
          applyCollapsed(collapsed);
          if (options.storageKey) saveCollapsedState(options.storageKey, collapsed);
        };
        titleBar.addEventListener('click', toggleCollapsed);
        titleBar.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleCollapsed();
          }
        });

        var stored = options.storageKey ? loadCollapsedState(options.storageKey) : null;
        applyCollapsed(stored === null ? !!options.defaultCollapsed : stored);
      }
    }

    card.appendChild(body);
    if (host) host.appendChild(card);
    return card;
  }

  // Button colour pairs, identical to the "WME GeoFile" script (WME-NP-GIS-Layers):
  // background + hover only, so every panel - including the provider sections that
  // will be added later (Django, ...) - speaks one visual language. `.npw-btn` itself
  // (size, radius, weight, transition) lives in injectWmsPanelStyles().
  var NPW_BUTTON_VARIANTS = {
    primary: 'npw-btn-primary', // positive: load / import / apply
    danger: 'npw-btn-danger',   // destructive: clear / remove
    neutral: 'npw-btn-neutral', // secondary: shift pad arrows
    accent: 'npw-btn-accent',   // panel accent (Nepal crimson)
  };

  // Full-width solid button - same shape, weight and hover as WME GeoFile's
  // createButton(). `variant` is a key of NPW_BUTTON_VARIANTS (default neutral),
  // `extraClass` is used by the shift pad for its compact size.
  function npwButton(host, label, title, variant, extraClass) {
    var btn = npwCreate(
      'button',
      'npw-btn ' + (NPW_BUTTON_VARIANTS[variant] || NPW_BUTTON_VARIANTS.neutral) + (extraClass ? ' ' + extraClass : ''),
      label
    );
    if (title) btn.title = title;
    if (host) host.appendChild(btn);
    return btn;
  }

  // Flex row of equal-width buttons - WME GeoFile's ".geofile-btn-row" layout.
  function npwButtonRow(host) {
    var row = npwCreate('div', 'npw-btn-row');
    if (host) host.appendChild(row);
    return row;
  }

  // 3x3 shift pad shared by the WMS and the GeoJSON shift controls.
  function npwBuildShiftPad(host, onShift, onReset) {
    var defs = [
      ['\u2196', 'Shift Up-Left', 'upleft'],
      ['\u2191', 'Shift Up', 'up'],
      ['\u2197', 'Shift Up-Right', 'upright'],
      ['\u2190', 'Shift Left', 'left'],
      [null, null, null],
      ['\u2192', 'Shift Right', 'right'],
      ['\u2199', 'Shift Down-Left', 'downleft'],
      ['\u2193', 'Shift Down', 'down'],
      ['\u2198', 'Shift Down-Right', 'downright'],
    ];
    var grid = npwCreate('div', 'npw-grid');
    defs.forEach(function (def) {
      if (!def[0]) {
        grid.appendChild(npwCreate('div', 'npw-grid-empty')); // centre cell stays empty
        return;
      }
      var btn = npwButton(null, def[0], def[1], 'neutral', 'npw-btn-sm');
      btn.addEventListener('click', function () {
        onShift(def[2]);
      });
      grid.appendChild(btn);
    });
    host.appendChild(grid);
    var resetBtn = npwButton(host, 'Reset Shift', 'Undo every shift applied to this layer', 'accent');
    resetBtn.addEventListener('click', onReset);
  }

  /* --------------------- master toggle + opacity storage -------------------- */
  // Stored as a bare string, defaulting to ON: only an explicit 'false' turns it off,
  // so a missing or unreadable entry keeps the layers visible.
  function loadMasterToggleState() {
    return npwLoadString(WMS_MASTER_STORAGE_KEY, null) !== 'false';
  }

  function saveMasterToggleState(state) {
    npwSaveString(WMS_MASTER_STORAGE_KEY, state ? 'true' : 'false');
  }

  function loadCategoryOpacity(category) {
    var stored = npwLoadEntry(WMS_CATEGORY_OPACITY_STORAGE_KEY, category, null);
    return typeof stored === 'number' ? stored : null;
  }

  function saveCategoryOpacity(category, opacity) {
    npwSaveEntry(WMS_CATEGORY_OPACITY_STORAGE_KEY, category, opacity);
  }

  // Per-layer WMS shifts the user nudged into place with the pad. Kept in metres of
  // content movement ({ east, north }), so the values do not depend on the map
  // projection and one can be copied straight into WMS_LAYER_SHIFT_PRESETS.
  function loadStoredLayerOffsets() {
    var all = npwLoadJson(WMS_LAYER_OFFSETS_STORAGE_KEY, {});
    return all && typeof all === 'object' ? all : {};
  }

  function saveStoredLayerOffsets(all) {
    npwSaveJson(WMS_LAYER_OFFSETS_STORAGE_KEY, all);
  }

  function loadGeoJsonOffsetsState() {
    var all = npwLoadJson(GEOJSON_LAYER_OFFSETS_STORAGE_KEY, {});
    var clean = {};
    if (all && typeof all === 'object') {
      Object.keys(all).forEach(function (name) {
        var entry = all[name];
        if (!entry || typeof entry !== 'object') return;
        var x = Number(entry.x) || 0;
        var y = Number(entry.y) || 0;
        if (Math.abs(x) > 1e-12 || Math.abs(y) > 1e-12) {
          clean[name] = { x: x, y: y };
        }
      });
    }
    geoJsonLayerOffsets = clean;
  }

  function saveGeoJsonOffsetsState() {
    var clean = {};
    Object.keys(geoJsonLayerOffsets).forEach(function (name) {
      var entry = geoJsonLayerOffsets[name];
      if (!entry) return;
      var x = Number(entry.x) || 0;
      var y = Number(entry.y) || 0;
      if (Math.abs(x) > 1e-12 || Math.abs(y) > 1e-12) {
        clean[name] = { x: x, y: y };
      } else {
        delete geoJsonLayerOffsets[name];
      }
    });
    npwSaveJson(GEOJSON_LAYER_OFFSETS_STORAGE_KEY, clean);
  }

  // Register the single master checkbox that owns every layer of the script.
  async function registerMasterLayerCheckbox() {
    if (!wmeSDK || !wmeSDK.LayerSwitcher) return;
    try {
      // Remove first so a re-init never leaves a stale checkbox behind.
      await wmeSDK.LayerSwitcher.removeLayerCheckbox({ name: scriptName });
    } catch (e) {
      // Not registered yet - expected on first run.
    }
    try {
      await wmeSDK.LayerSwitcher.addLayerCheckbox({ name: scriptName, isChecked: masterLayerToggleOn });
    } catch (e) {
      console.error(scriptName + ': could not register the master layer checkbox', e);
    }
  }

  // Apply a toggler's state to its OL2 layer(s) - the sidebar checkbox is UI only.
  // A layer that is switched off is hidden and then detached from the map, so an off
  // layer really is gone and no hidden tile grid is kept in memory.
  // Detaching may only happen for a layer that is actually attached: WME's
  // removeLayer() detaches the layer <div> unconditionally and throws NotFoundError
  // on removeChild when there is no such node.
  function applyLayerTogglerVisibility(toggler, visible) {
    for (var i = 0; i < toggler.layerArray.length; i++) {
      var layer = toggler.layerArray[i].layer;
      if (!layer) continue;
      var isOnMap = false;
      try {
        isOnMap = W.map.getLayers().indexOf(layer) !== -1;
      } catch (e) {
        isOnMap = false;
      }
      if (visible) {
        if (!isOnMap) W.map.addLayer(layer);
        // Opacity before showing: a newly attached OL2 layer carries its default (1.0), and
        // adding it is what makes the group's remembered opacity apply again after a refresh.
        // Set here rather than after setVisibility so the first painted tile is already correct.
        applyStoredCategoryOpacity(toggler);
        layer.setVisibility(true);
      } else {
        layer.setVisibility(false);
        if (!isOnMap) continue; // nothing to detach
        try {
          W.map.removeLayer(layer);
        } catch (e) {
          // The <div> was already detached - the layer is hidden either way.
          console.warn(scriptName + ': could not detach layer "' + layer.name + '" from the map', e);
        }
      }
    }
  }

  // Re-applies a toggler's remembered category opacity to its layers.
  // The slider writes the value on input and to localStorage, but that is all it used to do -
  // nothing read the stored value back onto the layers, so after a page refresh every layer
  // came back at OL2's default opacity while the slider still showed the saved position. This
  // is the missing half: it runs when a layer is attached and when the slider moves.
  // The storage key is the toggler's own `groupName`, which is exactly what the card's slider
  // is keyed by (buildLayerCategoryPanels groups by the same field).
  // A group with no stored value is left alone rather than forced to 1, so a layer whose own
  // opacity is set elsewhere (the Style Settings card) is not overridden by a default here.
  function applyStoredCategoryOpacity(toggler) {
    var group = toggler && toggler.groupName;
    if (!group) return;
    var opacity = loadCategoryOpacity(group);
    if (opacity === null) return;
    setTogglerOpacity(toggler, opacity);
  }

  /** Sets one opacity on every layer of a toggler that supports it. */
  function setTogglerOpacity(toggler, opacity) {
    toggler.layerArray.forEach(function (item) {
      if (item.layer && typeof item.layer.setOpacity === 'function') item.layer.setOpacity(opacity);
    });
  }

  // A layer is visible only when its sidebar checkbox is ticked AND the master
  // checkbox of the script in WME's layer switcher is on.
  function syncTogglerVisibility(toggler) {
    applyLayerTogglerVisibility(toggler, !!toggler.tabChecked && !!masterLayerToggleOn);
  }

  function syncAllTogglerVisibility() {
    for (var key in WMSLayerTogglers) syncTogglerVisibility(WMSLayerTogglers[key]);
    // The closure markers are not a WMS toggler, but the master checkbox still owns them.
    syncClosureLayerVisibility();
    // Same for the GalliMap pin. init() publishes the function to a module-level hook,
    // because this one cannot see the helpers defined inside init()'s scope.
    if (syncGalliMapPinVisibilityHook) syncGalliMapPinVisibilityHook();
  }

  // State is persisted under the pre-existing "WMSLayers" key, so preferences saved by
  // earlier implementations are picked up unchanged. Its two callers keep their own
  // console.warn: a lost layer selection is worth surfacing, unlike a lost panel toggle.
  function saveLayerTogglerStates() {
    var state = {};
    for (var key in WMSLayerTogglers) state[key] = !!WMSLayerTogglers[key].tabChecked;
    try {
      localStorage.setItem('WMSLayers', JSON.stringify(state));
    } catch (e) {
      console.warn(scriptName + ': could not save layer toggler states', e);
    }
    // Both the checkbox handler and the keyboard-shortcut handler end up here, so this
    // is the one place that keeps the group cards' "on/total" badges in sync.
    categoryCountRefreshers.forEach(function (refresh) {
      refresh();
    });
  }

  // Only loads the saved state into the togglers; the checkboxes and the layer
  // visibility are applied once the sidebar tab exists (see buildLayerCategoryPanels).
  function restoreLayerTogglerStates() {
    var state = npwLoadJson('WMSLayers', null);
    if (!state) return;
    for (var key in state) {
      var toggler = WMSLayerTogglers[key];
      if (!toggler) continue;
      toggler.tabChecked = !!state[key];
    }
  }

  // Build the category cards of the sidebar tab: one card per layer group, each
  // with an opacity slider for the whole group and a checkbox per layer.
  function buildLayerCategoryPanels(host) {
    // Rebuild-safe: drop the badge refreshers of a previous panel, if any.
    categoryCountRefreshers = [];
    var byGroup = {};
    var groupOrder = [];
    for (var key in WMSLayerTogglers) {
      var toggler = WMSLayerTogglers[key];
      var group = toggler.groupName || 'Other';
      if (!byGroup[group]) {
        byGroup[group] = [];
        groupOrder.push(group);
      }
      byGroup[group].push(toggler);
    }

    groupOrder.forEach(function (group) {
      var groupTogglers = byGroup[group];
      // Collapsible group card: the folded state is remembered per group name, so
      // "NP Places" can stay closed while "NP Roads" is open.
      var card = npwCard(host, group, { collapsible: true, storageKey: group });
      var cardBody = card.npwBody;

      // "on/total" badge in the title bar, so a collapsed group still shows how many
      // of its layers are enabled.
      var titleBar = card.querySelector('.npw-card-title');
      var countBadge = npwCreate('span', 'npw-card-count', '');
      titleBar.insertBefore(countBadge, titleBar.querySelector('.npw-caret'));
      var refreshCount = function () {
        var on = groupTogglers.filter(function (tg) {
          return !!tg.tabChecked;
        }).length;
        countBadge.textContent = on + '/' + groupTogglers.length;
      };
      refreshCount();
      categoryCountRefreshers.push(refreshCount);

      // Per-category opacity slider.
      var opacityRow = npwCreate('div', 'npw-opacity-row');
      opacityRow.appendChild(npwCreate('span', 'npw-opacity-label', 'Opacity'));
      var slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'npw-opacity-slider';
      slider.min = '0';
      slider.max = '1';
      slider.step = '0.1';
      var opacity = loadCategoryOpacity(group);
      if (opacity === null) {
        // Nothing stored yet - adopt the opacity of the first layer of the group.
        var firstItem = groupTogglers[0].layerArray[0];
        var firstLayer = firstItem && firstItem.layer;
        opacity = firstLayer && typeof firstLayer.opacity === 'number' ? firstLayer.opacity : 1;
      }
      slider.value = String(opacity);
      var valueLabel = npwCreate('span', 'npw-opacity-value', Math.round(opacity * 100) + '%');
      // The stored value is pushed onto the layers as the card is built too, so a layer that
      // was attached before this card existed (an auto-loaded group, or a layer restored on
      // start-up) picks it up rather than keeping OL2's default.
      groupTogglers.forEach(function (tg) {
        setTogglerOpacity(tg, opacity);
      });
      slider.addEventListener('input', function () {
        var newOpacity = parseFloat(slider.value);
        valueLabel.textContent = Math.round(newOpacity * 100) + '%';
        saveCategoryOpacity(group, newOpacity);
        groupTogglers.forEach(function (tg) {
          setTogglerOpacity(tg, newOpacity);
        });
      });
      opacityRow.appendChild(slider);
      opacityRow.appendChild(valueLabel);
      cardBody.appendChild(opacityRow);

      // One checkbox row per layer.
      groupTogglers.forEach(function (toggler) {
        var row = npwCreate('div', 'npw-layer-item');
        var checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'npw-checkbox';
        checkbox.checked = !!toggler.tabChecked;
        checkbox.addEventListener('change', function () {
          toggler.tabChecked = checkbox.checked;
          syncTogglerVisibility(toggler);
          saveLayerTogglerStates();
        });
        var label = npwCreate('label', 'npw-label', toggler.layerName);
        // Deliberately no htmlFor: this click handler is the only toggle path, so
        // clicking the label cannot double-toggle the checkbox.
        label.addEventListener('click', function () {
          checkbox.checked = !checkbox.checked;
          checkbox.dispatchEvent(new Event('change'));
        });
        row.appendChild(checkbox);
        row.appendChild(label);
        cardBody.appendChild(row);
        toggler.tabCheckbox = checkbox;
      });
    });
  }

  function addLayerToggler(groupName, layerName, isPublic, layerArray) {
    var layerToggler = {};
    layerToggler.layerName = layerName;
    layerToggler.groupName = groupName;
    // NOTE: isPublic is kept for call-site compatibility - SDK checkboxes have no
    // icon slot, so the old public/locked padlock icon can no longer be shown.
    layerToggler.serviceType =
      layerArray.filter(function (e) {
        return e.serviceType == 'XYZ';
      }).length > 0
        ? 'XYZ'
        : 'WMS';
    var layerShortcut = layerName.replace(/ /g, '_').replace('.', '');
    // Sidebar state: tabChecked is the persisted checkbox state of this layer in
    // the script's own tab, tabCheckbox is the DOM checkbox once the tab is built.
    layerToggler.tabChecked = false;
    layerToggler.tabCheckbox = null;
    layerToggler.layerArray = layerArray;
    for (var i = 0; i < layerArray.length; i++) {
      layerArray[i].layer.name = layerName + (layerArray.length > 1 ? ' ' + i : '');
    }
    // Register this toggler as an SDK shortcut. The key itself is assigned by the
    // user in WME Settings -> Keyboard Shortcuts (see initializeSDKShortcuts()).
    sdkShortcutDefs.push({
      id: 'NepaliWMS_' + layerShortcut.replace(/[^A-Za-z0-9]/g, '_'),
      description: 'WMS: ' + layerName,
      settingsKey: layerShortcut,
      callback: layerKeyShortcutEventHandler(layerToggler),
    });
    return layerToggler;
  }

  // Shortcut callback: toggles the layer's sidebar checkbox and applies visibility.
  function layerKeyShortcutEventHandler(toggler) {
    return function () {
      toggler.tabChecked = !toggler.tabChecked;
      if (toggler.tabCheckbox) toggler.tabCheckbox.checked = toggler.tabChecked;
      syncTogglerVisibility(toggler);
      saveLayerTogglerStates();
    };
  }

  // Builds the re-z-indexing pass for a set of togglers.
  //
  // Returns a FUNCTION rather than applying the z-indices itself, because the pass has to be
  // re-run every time a layer is added to or removed from the map (an OL2 layer re-added by
  // WME loses its z-index). The two call sites hand the result straight to the event handler.
  // Only layers with a positive zIndex are touched, so the base-zIndex layers are left alone.
  //
  // @param {Object} layerTogglers key -> toggler, normally WMSLayerTogglers
  // @returns {Function} the pass to run, taking no arguments
  function setZOrdering(layerTogglers) {
    return function () {
      var attached = new Set(W.map.getLayers());
      for (var key in layerTogglers) {
        var entries = layerTogglers[key].layerArray;
        for (var j = 0; j < entries.length; j++) {
          var item = entries[j];
          if (typeof item.zIndex === 'number' && item.zIndex > 0 && item.layer && attached.has(item.layer)) {
            item.layer.setZIndex(item.zIndex);
          }
        }
      }
    };
  }

  // OpenLayers 2 OVERRIDE - not called by anything in this script.
  //
  // WMS layers created with service type 'WMS_4326' are given getURL / getFullRequestString
  // replacements in their options, and OL2 calls both with `this` bound to the layer. That is
  // why they read `this.projection` / `this.epsg4326` below - those are OL2's own layer
  // properties, set from the options object of addNewLayer().
  //
  // The WMS 1.1.1 axis order is longitude,latitude, so the bounds are transformed FROM the
  // map projection INTO EPSG:4326 with reverseAxisOrder() - the mirror of what the default
  // getURL() does. Do not "simplify" the transform away.
  //
  // @param {OpenLayers.Bounds} bounds the tile bounds in the map projection
  // @returns {string} the full GetMap request URL
  function getUrl4326(bounds) {
    var newParams = {};
    bounds.transform(this.projection, this.epsg4326);
    newParams.BBOX = bounds.toArray(this.reverseAxisOrder());
    var imageSize = this.getImageSize(bounds);
    newParams.WIDTH = imageSize.w;
    newParams.HEIGHT = imageSize.h;
    // newParams.WIDTH = 742;
    // newParams.HEIGHT = 485;
    //from geoserver
    // newParams.WIDTH = 648;
    // newParams.HEIGHT = 768;
    var requestString = this.getFullRequestString(newParams);
    return requestString;
  }

  // OpenLayers 2 OVERRIDE - the companion of getUrl4326 above, with the same `this = layer`
  // calling convention.
  //
  // Forces SRS (not CRS - this is a WMS 1.1.1 request, see the version in addNewLayer) onto the
  // params before delegating to OL2, so the request string is built for the projection the
  // transformed bounds are already in. Setting it here rather than in the layer params is
  // deliberate: OL2's own getFullRequestString would otherwise stamp the map's projection on.
  //
  // @param {Object} newParams the request parameters, including BBOX / WIDTH / HEIGHT
  // @returns {string} the full request URL, via OL2's grid implementation
  function getFullRequestString4326(newParams) {
    this.params.SRS = 'EPSG:4326';
    return OL.Layer.Grid.prototype.getFullRequestString.apply(this, arguments);
  }

  // Helper function to remove Z coordinates from GeoJSON
  function removeZCoordinates(coords) {
    if (!coords) return coords;
    
    // Check if this is a coordinate pair [lon, lat] or [lon, lat, elevation]
    if (typeof coords[0] === 'number') {
      // It's a coordinate pair/triple - return only [lon, lat]
      return coords.slice(0, 2);
    }
    
    // It's an array of coordinates - recurse
    return coords.map(removeZCoordinates);
  }

  /* ==================================================================
     POSTAL CODES - Nepal government address sheet -> feature properties
     The published Google Sheet is fetched once (gviz JSON), cached in the same
     IndexedDB the styles use, and joined to the loaded ward polygons by
     State Code + District + GaPa/NaPa. The join is driven by the WARD KML's own
     properties - never by the Waze city name, which is only ever used for
     checking/display. The 5-digit city code comes straight from the sheet; the
     7-digit ward code is DERIVED from it plus the ward number (10106 + ward 1
     -> 1010601), which is the sheet's own convention (its "Ward Postal Codes"
     cell reads "1010601 to 11").
     ================================================================== */
  var POSTAL_SHEET_ID = '1vY1a2UU9X1j9EJTyBk4Rsg5RgrzDjYgUomETge7vLQI';
  var POSTAL_SHEET_URL =
    'https://docs.google.com/spreadsheets/d/' + POSTAL_SHEET_ID + '/gviz/tq?tqx=out:json';
  var POSTAL_DB_KEY = 'postal-codes'; // record key inside the shared styles store
  var POSTAL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
  var POSTAL_STATE_KEY = '_wme_nepali_wms_postal';

  // Column positions A..O of the sheet. Columns P..Z are unnamed and empty, so they are
  // deliberately not mapped: a label-keyed map would collapse all eleven into a single
  // '' key. These are gviz column ids, so a renamed header does not break us.
  var POSTAL_COLUMNS = {
    sn: 0,
    stateCode: 1,
    province: 2,
    district: 3,
    typeGnEn: 4,
    typeRect: 5,
    typeGn: 6,
    gapaNapa: 7,
    wazeCity: 8,
    cityName: 9,
    cityPostal: 10,
    wardCount: 11,
    wardPostalRange: 12,
    postalOffice: 13,
    remarks: 14,
  };

  // Province names, keyed on BOTH spellings the data uses: the two-letter state token the
  // ward KML carries inside its address ("Bhaktapur-9, BHAKTAPUR, BA") and the numeric
  // State Code the sheet uses (1-7). One map, so a name can never differ between the two
  // sources that derive it.
  var POSTAL_STATE_NAMES = {
    KO: 'Koshi',
    MA: 'Madhesh',
    BA: 'Bagmati',
    GA: 'Gandaki',
    LU: 'Lumbini',
    KA: 'Karnali',
    SU: 'Sudurpashchim',
    '1': 'Koshi',
    '2': 'Madhesh',
    '3': 'Bagmati',
    '4': 'Gandaki',
    '5': 'Lumbini',
    '6': 'Karnali',
    '7': 'Sudurpashchim',
  };

  var postalRows = null; // parsed sheet rows
  var postalIndex = null; // { byKey: Map, byUnit: Map }
  var postalLoaded = false;
  var postalFetchedAt = 0;
  var postalStatus = 'idle'; // idle | loading | ready | error
  var postalMessage = ''; // transient note, e.g. "stale cache"
  var postalError = '';
  var postalWardCodes = true; // 7-digit ward code vs 5-digit city code
  var postalAutoLoad = true;
  // Put the Waze city in front of the ward part of the card's address. On by default:
  // the sheet's Waze City Name column holds the sub-city / area / tole, so without it
  // the copied address is missing the one part a local reader uses to find the place.
  var postalSubCity = true;
  // Write "Bagmati Province" rather than a bare "Bagmati". On by default and switchable,
  // the same way the sub-city insert is, so an address can be written either way.
  var postalProvinceSuffix = true;
  // The single switch in the user's words: "Show postal card address". The card is drawn
  // ONLY when this is on AND a Nepal GIS ward (NP_W_*) KML layer is loaded - the two are
  // ANDed, so switching it off hides the card even with the ward on the map, and having no
  // ward loaded keeps the switch greyed out until one appears.
  var postalCardEnabled = true;
  var postalLoadPromise = null;
  var postalUiRefreshers = []; // the Settings card re-renders itself through these

  function postalNotifyUi() {
    postalUiRefreshers.forEach(function (fn) {
      try {
        fn();
      } catch (e) {
        console.warn(scriptName + ': postal UI refresh failed', e);
      }
    });
  }

  function postalSetStatus(status, message, error) {
    postalStatus = status;
    postalMessage = message || '';
    postalError = error || '';
    postalNotifyUi();
  }

  function postalStatusText() {
    if (postalStatus === 'loading') return 'Loading the postal code sheet...';
    if (postalStatus === 'error') return 'Could not load the sheet: ' + (postalError || 'unknown error');
    if (postalLoaded && postalRows) {
      var parts = [postalRows.length + ' rows indexed'];
      if (postalFetchedAt) {
        var mins = Math.round((Date.now() - postalFetchedAt) / 60000);
        parts.push(mins <= 0 ? 'fetched just now' : 'cached ' + mins + ' min ago');
      }
      if (postalMessage) parts.push(postalMessage);
      return parts.join(' - ') + '.';
    }
    return 'Not loaded yet.';
  }

  function postalCellValue(cell) {
    if (!cell) return '';
    if (cell.v === null || cell.v === undefined) {
      return cell.f === null || cell.f === undefined ? '' : String(cell.f);
    }
    return cell.v;
  }

  // Unwraps the gviz wrapper (an "O_o" marker line followed by
  // google.visualization.Query.setResponse({...});) and maps the columns positionally.
  function postalParseGviz(text) {
    var body = String(text);
    var start = body.indexOf('{');
    var end = body.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('unexpected gviz response');
    var payload = JSON.parse(body.slice(start, end + 1));
    var table = payload && payload.table;
    if (!table || !Array.isArray(table.rows)) throw new Error('gviz response has no table');
    var rows = [];
    table.rows.forEach(function (row) {
      var cells = row && row.c;
      if (!Array.isArray(cells)) return;
      var record = {};
      Object.keys(POSTAL_COLUMNS).forEach(function (name) {
        record[name] = postalCellValue(cells[POSTAL_COLUMNS[name]]);
      });
      // A trailing blank line (or a spacer row) carries neither of the two join keys.
      if (!String(record.district || '').trim() && !String(record.gapaNapa || '').trim()) return;
      rows.push(record);
    });
    if (!rows.length) throw new Error('the sheet returned no usable rows');
    return rows;
  }

  // Waze city names: exact match only (no transliteration), so whitespace and Unicode
  // form are the only things normalised - applied to BOTH sides of the compare.
  function postalNormalizeWazeName(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/\s+/g, ' ').trim().normalize('NFC');
  }

  // Upper-cased join part. State Code arrives as a number (1..7), so String() first;
  // upper-casing is safe here because these are ASCII values and it only absorbs case
  // drift - it never guesses at a spelling.
  function postalSlugPart(value) {
    if (value === null || value === undefined) return '';
    return String(value).trim().toUpperCase();
  }

  /** Full province name for a state code - the two-letter token or the numeric code. */
  function postalStateName(value) {
    if (value === null || value === undefined) return '';
    var key = postalSlugPart(value);
    return POSTAL_STATE_NAMES[key] || '';
  }

  // The province a ward polygon belongs to: the KML's numeric state code first, then the
  // two-letter token its address ends with. '' when neither is known.
  function postalStateNameOf(properties) {
    if (!properties) return '';
    var mapped =
      postalStateName(properties.ex_state_code) || postalStateName(properties.ex_PROVINCE_2);
    if (mapped) return mapped;
    var address = properties[NP_GIS_LABEL_FIELD];
    if (!address) return '';
    var parts = String(address).split(',');
    return postalStateName(parts[parts.length - 1]);
  }

  // Punctuation- and space-free form: "Bhaktapur Nagarpalika" -> "BHAKTAPURNAGARPALIKA".
  function postalTight(value) {
    return postalSlugPart(value).replace(/[^A-Z0-9]/g, '');
  }

  // Transliteration-tolerant form. The tile and the sheet spell the same local unit
  // differently often enough to matter (Balefi / Balephi, Illam / Ilam, Sunwarshi /
  // Sunawarshi), so the common Nepali romanisation pairs are folded together. BOTH
  // sides go through the same fold, so a spelling the two already share can never be
  // broken by it - only spellings that already differ can come together.
  function postalLoose(value) {
    return postalTight(value)
      .replace(/PH/g, 'F')
      .replace(/BH/g, 'B')
      .replace(/KH/g, 'K')
      .replace(/TH/g, 'T')
      .replace(/CH/g, 'C')
      .replace(/SH/g, 'S')
      .replace(/V/g, 'W')
      .replace(/EE/g, 'I')
      .replace(/OO/g, 'U')
      .replace(/AA/g, 'A')
      .replace(/([A-Z])\1+/g, '$1');
  }

  // Levenshtein similarity, 0..1. Only ever used as the LAST resort, scoped to one
  // district (a handful of candidates), and only accepted with a clear margin over the
  // runner-up - so it cannot silently pick a neighbouring local unit.
  function postalSimilarity(a, b) {
    var m = a.length;
    var n = b.length;
    if (!m || !n) return 0;
    var prev = [];
    for (var j = 0; j <= n; j++) prev[j] = j;
    for (var i = 1; i <= m; i++) {
      var current = [i];
      for (var k = 1; k <= n; k++) {
        current[k] = Math.min(
          prev[k] + 1,
          current[k - 1] + 1,
          prev[k - 1] + (a.charAt(i - 1) === b.charAt(k - 1) ? 0 : 1)
        );
      }
      prev = current;
    }
    return 1 - prev[n] / Math.max(m, n);
  }

  // A fuzzy name match has to clear both bars: similar enough on its own, AND a clear
  // margin over the next best candidate in the district. Anything less is left
  // unmatched - a wrong postal code is worse than none.
  var POSTAL_FUZZY_MIN = 0.78;
  var POSTAL_FUZZY_MARGIN = 0.1;
  var POSTAL_DISTRICT_MIN = 0.75;

  var postalDistrictAlias = new Map(); // "3|CHITAWAN" -> "CHITWAN"
  var postalMatchStats = { code: 0, key: 0, loose: 0, fuzzy: 0, miss: 0 };
  var postalLastPath = '';

  function postalBuildIndex(rows) {
    var byCode = new Map();
    var byKey = new Map();
    var byLoose = new Map();
    var byDistrict = new Map();
    var duplicates = 0;
    rows.forEach(function (row) {
      // City Postal Code is distinct on every row, so it is a name-free key - and the
      // municipality KML carries exactly this value in ex_Code.
      var code = postalSlugPart(row.cityPostal);
      if (code) byCode.set(code, row);

      var state = postalSlugPart(row.stateCode);
      var districtKey = state + '|' + postalSlugPart(row.district);

      var key = districtKey + '|' + postalTight(row.gapaNapa);
      if (byKey.has(key)) duplicates++;
      else byKey.set(key, row);

      var looseKey = districtKey + '|' + postalLoose(row.gapaNapa);
      if (!byLoose.has(looseKey)) byLoose.set(looseKey, row);

      if (!byDistrict.has(districtKey)) byDistrict.set(districtKey, []);
      byDistrict.get(districtKey).push(row);
    });
    if (duplicates) {
      console.warn(scriptName + ': ' + duplicates + ' duplicate postal join key(s) - keeping the first of each.');
    }
    return { byCode: byCode, byKey: byKey, byLoose: byLoose, byDistrict: byDistrict };
  }

  // The tile and the sheet do not always spell a district the same way (CHITAWAN vs
  // CHITWAN), so a district that is not found verbatim is resolved once against the
  // sheet's own district tokens for the same state, then memoised.
  function postalResolveDistrict(state, district) {
    var token = postalSlugPart(district);
    var districtKey = state + '|' + token;
    if (postalIndex.byDistrict.has(districtKey)) return token;
    if (postalDistrictAlias.has(districtKey)) return postalDistrictAlias.get(districtKey);
    var best = '';
    var bestScore = 0;
    postalIndex.byDistrict.forEach(function (list, key) {
      if (key.slice(0, state.length + 1) !== state + '|') return;
      var score = postalSimilarity(postalLoose(key.slice(state.length + 1)), postalLoose(token));
      if (score > bestScore) {
        bestScore = score;
        best = key.slice(state.length + 1);
      }
    });
    var resolved = bestScore >= POSTAL_DISTRICT_MIN ? best : '';
    postalDistrictAlias.set(districtKey, resolved);
    return resolved;
  }

  function postalFuzzyRow(districtKey, gapaNapa) {
    var candidates = postalIndex.byDistrict.get(districtKey);
    if (!candidates || !candidates.length) return null;
    var wanted = postalLoose(gapaNapa);
    var best = null;
    var bestScore = 0;
    var secondScore = 0;
    candidates.forEach(function (row) {
      var score = postalSimilarity(postalLoose(row.gapaNapa), wanted);
      if (score > bestScore) {
        secondScore = bestScore;
        bestScore = score;
        best = row;
      } else if (score > secondScore) {
        secondScore = score;
      }
    });
    if (!best || bestScore < POSTAL_FUZZY_MIN) return null;
    if (bestScore - secondScore < POSTAL_FUZZY_MARGIN) return null;
    return best;
  }

  // Resolves a feature to its sheet row. The order is deliberate: an exact postal code
  // first (name-free), then the exact name, then the transliteration fold, then - last
  // resort and district-scoped - a fuzzy name match. `postalLastPath` names the path
  // that succeeded, which is what the match summary logs.
  function postalLookupRow(stateCode, district, gapaNapa, explicitCode) {
    if (!postalIndex) return null;
    var code = postalSlugPart(explicitCode);
    if (code && postalIndex.byCode.has(code)) {
      postalLastPath = 'code';
      return postalIndex.byCode.get(code);
    }
    var state = postalSlugPart(stateCode);
    var resolved = postalResolveDistrict(state, district);
    if (!resolved) return null;
    var districtKey = state + '|' + resolved;
    var hit = postalIndex.byKey.get(districtKey + '|' + postalTight(gapaNapa));
    if (hit) {
      postalLastPath = 'key';
      return hit;
    }
    hit = postalIndex.byLoose.get(districtKey + '|' + postalLoose(gapaNapa));
    if (hit) {
      postalLastPath = 'loose';
      return hit;
    }
    hit = postalFuzzyRow(districtKey, gapaNapa);
    if (hit) postalLastPath = 'fuzzy';
    return hit;
  }

  // True only for a feature that actually names a local unit. A province or district
  // outline carries none, and is skipped before it can count as an unmatched row.
  function postalFeatureIsJoinable(properties) {
    return !!(properties && (properties.ex_gapa_napa || properties.ex_GAPA_NAP_2));
  }

  // The sheet row for a loaded feature, read from its own KML properties. A ward KML
  // carries ex_state_code / ex_district / ex_gapa_napa; the municipality KML carries
  // ex_PROVINCE_2 / ex_DISTRICT_3 / ex_GAPA_NAP_2 plus its own exact ex_Code.
  function postalLookupProperties(properties) {
    if (!properties) return null;
    return postalLookupRow(
      properties.ex_state_code || properties.ex_PROVINCE_2,
      properties.ex_district || properties.ex_DISTRICT_3,
      properties.ex_gapa_napa || properties.ex_GAPA_NAP_2,
      properties.ex_Code
    );
  }

  // The 7-digit ward code: the sheet's 5-digit city code with the ward number padded to
  // two digits appended (10106 + ward 1 -> "1010601"). A ward outside the sheet's own
  // Ward Count is left WITHOUT a ward code rather than given a wrong one.
  function postalWardCode(row, wardNo) {
    var base = postalSlugPart(row && row.cityPostal);
    if (!base) return '';
    var ward = Number(wardNo);
    if (!isFinite(ward) || ward < 1) return '';
    var count = Number(row.wardCount);
    if (isFinite(count) && count >= 1 && ward > count) return '';
    return base + String(ward).padStart(2, '0');
  }

  // Writes the postal properties onto a loaded feature. Returns true on a match.
  function postalAnnotateFeature(properties) {
    if (!postalIndex || !postalFeatureIsJoinable(properties)) return false;
    postalLastPath = '';
    var row = postalLookupProperties(properties);
    if (!row) {
      postalMatchStats.miss++;
      // Fail OPEN: no match simply means no postal properties, never a wrong one.
      delete properties.postal_code;
      delete properties.postal_ward_code;
      delete properties.postal_state;
      return false;
    }
    postalMatchStats[postalLastPath] += 1;
    properties.postal_code = postalSlugPart(row.cityPostal);
    var wardCode = postalWardCode(row, properties.ex_new_ward_n);
    if (wardCode) properties.postal_ward_code = wardCode;
    else delete properties.postal_ward_code;
    // The full province name, from the row's own State Code through the shared map (the
    // sheet's province column is only the fallback), so it can be picked as a label field
    // without the address card being involved at all.
    var stateName = postalStateName(row.stateCode) || String(row.province || '').trim();
    if (stateName) properties.postal_state = stateName;
    else delete properties.postal_state;
    return true;
  }

  // Re-annotates every loaded layer - used when the sheet arrives after them. Every
  // feature that names a local unit is tried, so the municipality level is covered as
  // well as the wards; a province or district outline is skipped inside the annotator.
  function postalApplyToLoadedLayers() {
    if (!postalIndex) return 0;
    postalMatchStats = { code: 0, key: 0, loose: 0, fuzzy: 0, miss: 0 };
    var touched = 0;
    loadedGeoJSONLayers.forEach(function (info) {
      if (!info || !Array.isArray(info.sdkFeatures)) return;
      var matched = 0;
      info.sdkFeatures.forEach(function (feature) {
        if (postalAnnotateFeature(feature.properties)) matched++;
      });
      if (matched) {
        scheduleStyleApply(info.name); // picks up a postal label field if one is set
        touched++;
      }
    });
    var total =
      postalMatchStats.code + postalMatchStats.key + postalMatchStats.loose + postalMatchStats.fuzzy;
    console.log(
      scriptName +
        ': postal codes applied to ' +
        total +
        ' feature(s) in ' +
        touched +
        ' layer(s) - by code ' +
        postalMatchStats.code +
        ', exact name ' +
        postalMatchStats.key +
        ', folded name ' +
        postalMatchStats.loose +
        ', fuzzy ' +
        postalMatchStats.fuzzy +
        ', unmatched ' +
        postalMatchStats.miss +
        '.'
    );
    // A segment can already be selected while the sheet is arriving, so the address card
    // (which shows the code) has to be rebuilt once the codes exist.
    postalScheduleAddressCard();
    return touched;
  }

  var postalSelfCheckResult = null;

  // Cross-checks our derived ward code against the sheet's own "Ward Postal Codes" cell
  // ("1010601 to 11"). This is a canary for a change of convention in the sheet: if the
  // government ever stops using the padded-ward suffix, the mismatch count says so
  // instead of the codes silently going wrong.
  //
  // It also re-derives the province from the code itself. The 7-digit code is 1+2+2+2 -
  // province, district, municipality, ward (2060105 = province 2, district 06,
  // municipality 01, ward 05) - so the first digit of the 5-digit city code has to equal
  // the row's own State Code. That is an independent check of the two keys the join is
  // indexed on, not just of the ward suffix.
  function postalSelfCheck() {
    if (!postalRows || !postalRows.length) return null;
    var checked = 0;
    var mismatched = 0;
    var stateChecked = 0;
    var stateMismatched = 0;
    postalRows.forEach(function (row) {
      var match = String(row.wardPostalRange || '').match(/\d{5,}/);
      if (match) {
        var derived = postalWardCode(row, 1);
        if (derived) {
          checked++;
          if (derived !== match[0]) mismatched++;
        }
      }
      var code = postalSlugPart(row.cityPostal);
      var state = postalSlugPart(row.stateCode);
      if (/^\d{5}$/.test(code) && /^\d+$/.test(state)) {
        stateChecked++;
        if (Number(code.charAt(0)) !== Number(state)) stateMismatched++;
      }
    });
    postalSelfCheckResult = checked ? { checked: checked, mismatched: mismatched } : null;
    if (checked) {
      console.log(
        scriptName +
          ': postal self-check - ' +
          (checked - mismatched) +
          '/' +
          checked +
          ' sheet rows match the derived ward-1 code' +
          (mismatched ? ' (' + mismatched + ' differ).' : '.')
      );
    }
    if (stateChecked) {
      console.log(
        scriptName +
          ': postal self-check - ' +
          (stateChecked - stateMismatched) +
          '/' +
          stateChecked +
          ' sheet rows have a city code whose province digit matches the State Code' +
          (stateMismatched ? ' (' + stateMismatched + ' differ).' : '.')
      );
    }
    return postalSelfCheckResult;
  }

  // --- IndexedDB cache (shares the style store) ---------------------------
  function postalLoadCached() {
    return styleDbGet(POSTAL_DB_KEY).then(function (record) {
      var value = record && record.style;
      return value && Array.isArray(value.rows) ? value : null;
    });
  }

  // The postal sheet is by far the largest record this script writes - one row per ward,
  // each with several fields - so it is the one put that asks to close its transaction
  // immediately instead of leaving the engine to decide when the queue has drained.
  function postalSaveCached(rows, fetchedAt) {
    return styleDbRequest('readwrite', function (store) {
      return store.put({ key: POSTAL_DB_KEY, style: { rows: rows, fetchedAt: fetchedAt } });
    }, true);
  }

  function postalClearCached() {
    return styleDbDelete(POSTAL_DB_KEY);
  }

  function postalFetchRows() {
    return npGisFetchText(POSTAL_SHEET_URL, 45000).then(postalParseGviz);
  }

  function postalInstallRows(rows, fetchedAt, source) {
    postalRows = rows;
    postalIndex = postalBuildIndex(rows);
    postalDistrictAlias = new Map(); // any district alias is derived from the old index
    postalFetchedAt = Number(fetchedAt) || Date.now();
    postalLoaded = true;
    console.log(scriptName + ': postal codes ready from ' + source + ' (' + rows.length + ' rows).');
    postalSelfCheck();
    postalApplyToLoadedLayers();
  }

  // Loads the sheet, preferring a still-fresh cache. `force` always re-fetches.
  function postalEnsureLoaded(force) {
    if (postalLoadPromise && !force) return postalLoadPromise;
    if (postalLoaded && !force) return Promise.resolve();
    postalSetStatus('loading', '', '');
    postalLoadPromise = Promise.resolve()
      .then(function () {
        return force ? null : postalLoadCached();
      })
      .then(function (cached) {
        if (cached) {
          var age = Date.now() - Number(cached.fetchedAt || 0);
          if (age >= 0 && age < POSTAL_CACHE_TTL_MS) {
            postalInstallRows(cached.rows, cached.fetchedAt, 'cache');
            postalSetStatus('ready', '', '');
            return null;
          }
        }
        return postalFetchRows().then(function (rows) {
          var fetchedAt = Date.now();
          postalInstallRows(rows, fetchedAt, 'network');
          postalSetStatus('ready', '', '');
          return postalSaveCached(rows, fetchedAt);
        });
      })
      .catch(function (e) {
        var message = e && e.message ? e.message : String(e);
        if (postalLoaded) {
          // Keep serving the last known codes rather than emptying the map.
          postalSetStatus('ready', 'refresh failed (' + message + ')', '');
          return null;
        }
        return postalLoadCached().then(function (cached) {
          if (cached) {
            postalInstallRows(cached.rows, cached.fetchedAt, 'stale cache');
            postalSetStatus('ready', 'stale cache - ' + message, '');
            return null;
          }
          postalSetStatus('error', '', message);
        });
      })
      .then(function () {
        postalLoadPromise = null;
      });
    return postalLoadPromise;
  }

  // --- Persisted switches -------------------------------------------------
  function loadPostalState() {
    var saved = npwLoadJson(POSTAL_STATE_KEY, {});
    if (typeof saved.wardCodes === 'boolean') postalWardCodes = saved.wardCodes;
    if (typeof saved.autoLoad === 'boolean') postalAutoLoad = saved.autoLoad;
    if (typeof saved.subCity === 'boolean') postalSubCity = saved.subCity;
    if (typeof saved.provinceSuffix === 'boolean') postalProvinceSuffix = saved.provinceSuffix;
    if (typeof saved.cardEnabled === 'boolean') postalCardEnabled = saved.cardEnabled;
  }

  function savePostalState() {
    npwSaveJson(POSTAL_STATE_KEY, {
      wardCodes: postalWardCodes,
      autoLoad: postalAutoLoad,
      subCity: postalSubCity,
      provinceSuffix: postalProvinceSuffix,
      cardEnabled: postalCardEnabled,
    });
  }

  /** True while at least one Nepal GIS ward polygon is loaded - the KML_Wards tree from
   *  kid4rm90s.github.io. That is the layer the postal card's ward lookup reads: every
   *  feature that carries the ex_Address / ex_new_ward_n fields the code is derived from
   *  comes from it. The Lalitpur HN ward group is a different dataset and is deliberately
   *  NOT counted - its polygons have no State Code / district / GaPa-NaPa fields, so no
   *  postal code can be resolved from them. */
  function postalHasWardLayer() {
    var prefix = NP_GIS_LEVEL_PREFIX.ward;
    for (var i = 0; i < loadedGeoJSONLayers.length; i++) {
      var info = loadedGeoJSONLayers[i];
      if (info.layerType !== 'ward') continue;
      if (!prefix || String(info.name).indexOf(prefix) === 0) return true;
    }
    return false;
  }

  /** Re-runs the address card when the NP_W_ ward layers appear or disappear, so both the
   *  card and the greyed-out state of its switch follow the map without waiting for the
   *  next selection change or the next Settings repaint. */
  function postalNotifyWardLayersChanged() {
    postalNotifyUi();
    postalScheduleAddressCard();
  }

  // "Postal Codes" card in the Settings tab: loads/refreshes the sheet, reports what is
  // cached, and picks between the 5-digit city code and the 7-digit ward code.
  // `refreshAttributes` re-reads the label-field attribute list, which is how the new
  // postal_code / postal_ward_code keys appear in the picker.
  function buildPostalCard(host, refreshAttributes) {
    var card = npwCard(host, 'Postal Codes');
    card.appendChild(
      npwCreate(
        'div',
        'npw-status',
        'Postal codes come from the published government address sheet and are matched to the loaded polygons ' +
          'by <em>State Code + District + GaPa/NaPa</em> - taken from the KML\'s own fields, not from the Waze ' +
          'city name. A municipality matches by its own postal code where the KML carries one; a ward falls back ' +
          'to its name, folding the common Nepali romanisation pairs and, last, a district-scoped fuzzy match. ' +
          'The 5-digit city code is read from the sheet; the 7-digit ward code is derived from it plus the ward ' +
          'number. Matches are written to every matched feature as postal_code, postal_ward_code and ' +
          'postal_state (the full province name - KO/MA/BA/GA/LU/KA/SU or 1-7), so any of them can be chosen ' +
          'as a label field.'
      )
    );

    var statusEl = npwCreate('div', 'npw-status', '');
    statusEl.id = 'npwPostalStatus';
    card.appendChild(statusEl);

    var wardToggle = npwCreate('label', 'npw-field-toggle');
    wardToggle.title = 'On: the 7-digit ward code (1010601). Off: the 5-digit city code (10106).';
    var wardBox = document.createElement('input');
    wardBox.type = 'checkbox';
    wardBox.id = 'npwPostalWardCodes';
    wardBox.className = 'npw-checkbox';
    wardToggle.appendChild(wardBox);
    wardToggle.appendChild(document.createTextNode('Use the 7-digit ward postal code'));
    card.appendChild(wardToggle);

    var autoToggle = npwCreate('label', 'npw-field-toggle');
    autoToggle.title = 'Fetch the sheet once at start-up. A cached copy is reused for 24 hours.';
    var autoBox = document.createElement('input');
    autoBox.type = 'checkbox';
    autoBox.id = 'npwPostalAutoLoad';
    autoBox.className = 'npw-checkbox';
    autoToggle.appendChild(autoBox);
    autoToggle.appendChild(document.createTextNode('Load on start-up (cached 24 h)'));
    card.appendChild(autoToggle);

    var subCityToggle = npwCreate('label', 'npw-field-toggle');
    subCityToggle.title =
      'Put the Waze city in front of the ward part of the address card, e.g. ' +
      '"Pathlaiya, Jitpur Simara-1, Bara, Madhesh, 2070301, Nepal". The Waze city is the sub-city / area / ' +
      'tole within the ward\'s local unit, which is why it goes before the ward. Turn this off to copy the ' +
      'address without it.';
    var subCityBox = document.createElement('input');
    subCityBox.type = 'checkbox';
    subCityBox.id = 'npwPostalSubCity';
    subCityBox.className = 'npw-checkbox';
    subCityToggle.appendChild(subCityBox);
    subCityToggle.appendChild(document.createTextNode('Combine the sub-city in the address'));
    card.appendChild(subCityToggle);

    var provinceToggle = npwCreate('label', 'npw-field-toggle');
    provinceToggle.title =
      'Write the province out in full in the address card, e.g. "Bagmati Province" instead of a bare "Bagmati". ' +
      'The word is only added to a name the script resolved from its own code-to-name map, so a token it does not ' +
      'know is still printed exactly as the KML wrote it. Turn this off for the bare name.';
    var provinceBox = document.createElement('input');
    provinceBox.type = 'checkbox';
    provinceBox.id = 'npwPostalProvinceSuffix';
    provinceBox.className = 'npw-checkbox';
    provinceToggle.appendChild(provinceBox);
    provinceToggle.appendChild(document.createTextNode('Combine Province in the address'));
    card.appendChild(provinceToggle);

    var cardToggle = npwCreate('label', 'npw-field-toggle');
    cardToggle.title =
      'Show the postal address card in the edit panel when a segment or a venue is selected. ' +
      'The card needs the Nepal GIS ward polygons to read a code from, so this switch is greyed ' +
      'out until at least one Ward (NP_W_) layer from the Nepal GIS Layers card is loaded - see ' +
      'the Ward level there. With no ward layer loaded there is no code to show.';
    var cardBox = document.createElement('input');
    cardBox.type = 'checkbox';
    cardBox.id = 'npwPostalCardEnabled';
    cardBox.className = 'npw-checkbox';
    cardToggle.appendChild(cardBox);
    cardToggle.appendChild(document.createTextNode('Show postal card address'));
    card.appendChild(cardToggle);

    var buttons = npwButtonRow(card);
    var refreshBtn = npwButton(
      buttons,
      'Load / Refresh',
      'Fetch the sheet and rebuild the postal index',
      'primary'
    );
    var clearBtn = npwButton(buttons, 'Clear cache', 'Forget the cached copy of the sheet', 'danger');

    refreshBtn.addEventListener('click', function () {
      postalEnsureLoaded(true);
    });
    clearBtn.addEventListener('click', function () {
      postalClearCached().then(function () {
        postalRows = null;
        postalIndex = null;
        postalLoaded = false;
        postalFetchedAt = 0;
        postalSetStatus('idle', '', '');
      });
    });
    wardBox.addEventListener('change', function () {
      postalWardCodes = wardBox.checked;
      savePostalState();
      postalNotifyUi();
    });
    autoBox.addEventListener('change', function () {
      postalAutoLoad = autoBox.checked;
      savePostalState();
      if (postalAutoLoad) postalEnsureLoaded(false);
    });
    subCityBox.addEventListener('change', function () {
      postalSubCity = subCityBox.checked;
      savePostalState();
      // The card is always rebuilt from scratch, so the address it shows and copies
      // follows this switch straight away - no repaint hook of its own is needed.
      postalScheduleAddressCard();
    });
    provinceBox.addEventListener('change', function () {
      postalProvinceSuffix = provinceBox.checked;
      savePostalState();
      postalScheduleAddressCard();
    });
    cardBox.addEventListener('change', function () {
      postalCardEnabled = cardBox.checked;
      savePostalState();
      // The card is rebuilt from scratch, so switching this off removes the one on screen
      // and switching it back on brings it back for the current selection.
      postalScheduleAddressCard();
    });

    /** The switch follows the map: it is only usable while an NP_W_ ward layer is loaded,
     *  because that layer is the only place the card's postal code comes from. */
    function refreshPostalCardToggle() {
      var hasWard = postalHasWardLayer();
      cardBox.checked = !!postalCardEnabled;
      cardBox.disabled = !hasWard;
      cardToggle.classList.toggle('npw-disabled', !hasWard);
      cardToggle.title = hasWard
        ? 'Show the postal address card in the edit panel when a segment or a venue is selected. ' +
          'Turn this off to hide the card even while the ward polygons are loaded.'
        : 'Unavailable until a Nepal GIS Ward layer is loaded: the card reads its postal code ' +
          'from those polygons. Tick Ward on the Nepal GIS Layers card (zoom 14+), then this ' +
          'switch becomes available.';
    }

    postalUiRefreshers.push(function () {
      wardBox.checked = !!postalWardCodes;
      autoBox.checked = !!postalAutoLoad;
      subCityBox.checked = !!postalSubCity;
      provinceBox.checked = !!postalProvinceSuffix;
      refreshPostalCardToggle();
      statusEl.textContent = postalStatusText();
      var busy = postalStatus === 'loading';
      refreshBtn.disabled = busy;
      refreshBtn.textContent = busy ? 'Loading...' : 'Load / Refresh';
      if (refreshAttributes) refreshAttributes();
    });

    // First paint, then the start-up load.
    wardBox.checked = !!postalWardCodes;
    autoBox.checked = !!postalAutoLoad;
    subCityBox.checked = !!postalSubCity;
    provinceBox.checked = !!postalProvinceSuffix;
    refreshPostalCardToggle();
    statusEl.textContent = postalStatusText();
    if (postalAutoLoad) postalEnsureLoaded(false);
  }

  /* ------------------------------------------------------------------
     Postal address card in the segment edit panel
     Shows the community address format for the selected segment: street name,
     the ward it sits in, its postal code and the country. The ward is found by
     testing the segment's midpoint against the loaded ward polygons - bounding
     box first, then a real point-in-polygon - so the code shown is the one
     belonging to the ward the segment is actually inside.

     It is inserted ABOVE the "Alternate addresses" block
     (.alt-streets-control), i.e. directly under the address inputs.
     ------------------------------------------------------------------ */
  var POSTAL_ADDRESS_CARD_ID = 'npw-postal-address-card';
  var postalAddressTimer = null;
  var postalAddressRetry = 0; // bounded retries while the edit panel is still rendering

  // Place categories that get NO postal address card. All three are sub-categories of
  // VENUE_MAIN_CATEGORY.NATURAL_FEATURES, and a place of this kind is a natural feature -
  // a tract of forest, a river, a canal - where a postal address is meaningless and the
  // card would only invite a wrong address into the description. The ids are the SDK's
  // VENUE_SUBCATEGORIES values, compared exactly; no localisation is involved.
  var POSTAL_BLOCKED_VENUE_CATEGORIES = ['FOREST_GROVE', 'RIVER_STREAM', 'CANAL'];

  /** True when a venue carries any of the blocked natural-feature categories. */
  function postalVenueHasBlockedCategory(venue) {
    var categories = venue && venue.categories;
    if (!categories || !categories.length) return false;
    for (var i = 0; i < categories.length; i++) {
      if (POSTAL_BLOCKED_VENUE_CATEGORIES.indexOf(categories[i]) !== -1) return true;
    }
    return false;
  }

  /** Ray-casting point-in-polygon test over a single ring. */
  function postalPointInRing(point, ring) {
    var x = point[0];
    var y = point[1];
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0];
      var yi = ring[i][1];
      var xj = ring[j][0];
      var yj = ring[j][1];
      // Standard crossing test; the ring is treated as closed because j wraps to the
      // last vertex on the first iteration.
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  /** Point-in-polygon with hole support: inside exterior ring [0] and outside all hole rings [1..]. */
  function postalPointInPolygonRings(point, rings) {
    if (!Array.isArray(rings) || !rings.length) return false;
    if (!postalPointInRing(point, rings[0])) return false;
    for (var h = 1; h < rings.length; h++) {
      if (postalPointInRing(point, rings[h])) return false;
    }
    return true;
  }

  function postalPointInFeature(point, feature) {
    var geometry = feature && feature.geometry;
    if (!geometry || !geometry.coordinates) return false;
    if (geometry.type === 'Polygon') return postalPointInPolygonRings(point, geometry.coordinates);
    if (geometry.type === 'MultiPolygon') {
      for (var i = 0; i < geometry.coordinates.length; i++) {
        if (postalPointInPolygonRings(point, geometry.coordinates[i])) return true;
      }
    }
    return false;
  }

  // The loaded ward polygon a point falls inside, or null. The precomputed __bbox makes
  // this a four-number compare for all but the one or two features that can contain it.
  function postalWardAtPoint(point) {
    var found = null;
    loadedGeoJSONLayers.forEach(function (info) {
      if (found || info.layerType !== 'ward' || !Array.isArray(info.sdkFeatures)) return;
      for (var i = 0; i < info.sdkFeatures.length; i++) {
        var feature = info.sdkFeatures[i];
        var box = featureBbox(feature);
        if (box && (point[0] < box[0] || point[0] > box[2] || point[1] < box[1] || point[1] > box[3])) {
          continue;
        }
        if (postalPointInFeature(point, feature)) {
          found = feature;
          return;
        }
      }
    });
    return found;
  }

  function postalRemoveAddressCard() {
    var card = document.getElementById(POSTAL_ADDRESS_CARD_ID);
    if (card) card.remove();
  }

  // "LALITPUR" -> "Lalitpur", "RUKUM EAST" -> "Rukum East". The KML carries the district -
  // and sometimes the local unit - in SHOUTING CASE, which next to a normally-cased street
  // name looked wrong. This is a DISPLAY-only fix: the join and every comparison keep the
  // original value, they never see this one.
  function postalTitleCase(value) {
    return String(value)
      .trim()
      .toLowerCase()
      .replace(/(^|[^a-z0-9])([a-z])/g, function (match, lead, ch) {
        return lead + ch.toUpperCase();
      });
  }

  // The KML's ex_Address ends with the two-letter state token ("Bhaktapur-9, BHAKTAPUR, BA").
  // That token is expanded to the full province name - with or without the "Province"
  // suffix, per the Settings switch (see postalProvinceLabel) - and the part before it is
  // re-cased, so the card reads as a real address; an address whose last part is not a
  // known token is returned exactly as the KML wrote it.
  function postalExpandStateToken(address) {
    var text = String(address);
    var parts = text.split(',');
    if (parts.length < 2) return text;
    var lastIndex = parts.length - 1;
    var token = parts[lastIndex];
    var full = postalProvinceLabel(token);
    if (!full) return text;
    // Only the text of a part changes; whatever whitespace the KML put around the commas is
    // kept, so a first part that has none does not silently gain a leading space.
    var leadingSpace = function (part) {
      var match = part.match(/^\s*/);
      return match ? match[0] : '';
    };
    parts[lastIndex] = leadingSpace(token) + full;
    // The part before the state token is the district in the three-part form ("ward, district,
    // state") and the ward-municipality part when the address carries only two - either way
    // it is what the KML shouts, so it is the one that needs re-casing.
    parts[lastIndex - 1] = leadingSpace(parts[lastIndex - 1]) + postalTitleCase(parts[lastIndex - 1]);
    return parts.join(',');
  }

  // "Bhaktapur-9, BHAKTAPUR, Bagmati" - the KML's own ex_Address with its state token
  // expanded, when the ward is known.
  function postalAddressMiddle(properties) {
    if (!properties) return '';
    var address = properties[NP_GIS_LABEL_FIELD];
    if (address) return postalExpandStateToken(address);
    var ward = properties.ex_new_ward_n;
    var municipality = properties.ex_gapa_napa || '';
    var head = municipality ? municipality + (ward ? '-' + ward : '') : '';
    // ex_state_code is the numeric code and ex_Province is the two-letter token (the KML
    // carries "BA", not "Bagmati"), so both go through the shared map before anything is
    // printed. The fully-resolved name also picks up the "Province" suffix here, while a
    // raw token that the map does not know is printed exactly as the KML wrote it.
    var province =
      postalProvinceLabel(properties.ex_state_code) ||
      postalProvinceLabel(properties.ex_Province) ||
      properties.ex_Province ||
      '';
    return [head, postalTitleCase(properties.ex_district), province].filter(Boolean).join(', ');
  }

  // The code to show, per the switch on the Postal Codes card.
  function postalDisplayCode(properties) {
    if (!properties) return '';
    if (postalWardCodes) return properties.postal_ward_code || properties.postal_code || '';
    return properties.postal_code || properties.postal_ward_code || '';
  }

  // The province as the address card writes it: the full name from the shared map, with
  // the word "Province" appended ("Bagmati" -> "Bagmati Province") while the Settings
  // switch is on. " Province" is only added to a name the map actually resolved, so a raw
  // KML token ("BA") or a missing value is left alone rather than being dressed up as a
  // name it is not - turning the switch off simply drops the suffix and leaves the name.
  // Card display only: `postal_state` on a feature - and therefore any label field built
  // from it - keeps the bare name the rest of the script works with.
  function postalProvinceLabel(value) {
    var name = postalStateName(value);
    if (!name) return '';
    return postalProvinceSuffix ? name + ' Province' : name;
  }

  // The sub-city / area / tole of the ward, taken from the sheet's "Waze City Name"
  // column - the column the sheet itself uses to say which Waze city the ward belongs to
  // (its "City Name" column is the local unit, i.e. the municipality). That is the name
  // the address card shows and copies: while WME stores a per-place city, "Pathlaiya" is
  // an area WITHIN Jitpur Simara, not a second municipality, so the sheet's value is the
  // one that belongs in a postal address. Rendered EXACTLY as the sheet writes it - a
  // name that carries Devanagari is left alone, and so is its casing.
  function postalSubCityName(sheetRow) {
    return postalNormalizeWazeName(sheetRow && sheetRow.wazeCity);
  }

  // True when the Waze city of the segment is a sub-city of the ward the segment sits in,
  // i.e. the sheet names a different Waze city for that ward. The comparison is the exact
  // one the card's warning uses - normalised whitespace/Unicode form, no transliteration -
  // and it is shared so the inserted name and the warning can never disagree about
  // whether there is a sub-city at all. '' on either side means the sheet cannot say, and
  // then nothing is inserted and nothing is warned about.
  function postalIsSubCity(cityName, sheetRow) {
    var city = postalNormalizeWazeName(cityName);
    var subCity = postalSubCityName(sheetRow);
    return !!(city && subCity && city !== subCity);
  }

  // WME's placeholders for a missing name must not be shown as if they were real names.
  function postalRealName(name) {
    var text = name ? String(name).trim() : '';
    if (!text || /^none$/i.test(text) || /^unnamed/i.test(text)) return '';
    return text;
  }

  // Street + city of a segment in ONE SDK call. Segments.getAddress() returns the
  // resolved SegmentAddress ({ street, city, state, country, altStreets }), which is what
  // the edit panel itself shows. This is the only way to get the city: the Segment object
  // carries primaryStreetId but NO city id of its own.
  // The city is used for CHECKING only - the match is driven by the ward polygon - so a
  // missing or renamed city can only ever be reported, never allowed to change the code.
  async function postalSegmentAddress(segment) {
    var names = { street: '', city: '' };
    try {
      if (!segment) return names;
      var address = await wmeSDK.DataModel.Segments.getAddress({ segmentId: segment.id });
      if (!address) return names;
      names.street = postalRealName(address.street && address.street.name);
      names.city = postalRealName(address.city && address.city.name);
    } catch (e) {
      console.warn(scriptName + ': could not read the segment address', e);
    }
    return names;
  }

  // Street + city of a venue in ONE SDK call, the way postalSegmentAddress does it for a
  // segment. Venues.getAddress() is the same shape ({ street, city, state, country, ... }),
  // so a venue's address is read from the same place the editor reads it - rather than
  // scraped from the panel, which would break on a WME rename.
  // A venue whose address was never filled in comes back with WME's "None" placeholder,
  // which is filtered here exactly as it is for a street name.
  async function postalVenueAddress(venue) {
    var names = { street: '', city: '', houseNumber: '' };
    try {
      if (!venue) return names;
      var address = await wmeSDK.DataModel.Venues.getAddress({ venueId: venue.id });
      if (!address) return names;
      names.street = postalRealName(address.street && address.street.name);
      names.city = postalRealName(address.city && address.city.name);
      // A venue has a house number, a segment does not - it is the one field the venue address
      // carries on top of the base address, and it belongs in front of the street.
      names.houseNumber = postalRealName(address.houseNumber);
    } catch (e) {
      // A venue that carries no address at all is normal - its fields are left untouched - so
      // this is a plain miss rather than a warning-worthy failure.
      return names;
    }
    return names;
  }

  // The element WME is rendering the feature editor into, or null.
  // A segment panel is #edit-panel and a venue panel is #venue-edit-general - plain document
  // elements, so one lookup each is enough, and they are the only two ids WME uses for a
  // feature this script shows a card for.
  function postalEditPanel() {
    return document.getElementById('edit-panel') || document.getElementById('venue-edit-general');
  }

  // Attaches the card to the feature editor, or removes it when there is nowhere to put it.
  // A segment and a venue panel expose the same address container, `.address-edit-view`, and it
  // is the only anchor used. A segment also has `.alt-streets-control` inside it, a venue does
  // not - hence the two branches: insert before that block when it exists, otherwise append to
  // the view, which lands the card under the address fields either way.
  // Nothing is ever appended to the panel itself, so the card can never end up above the whole
  // form - the failure this avoids.
  // @param {Element} card the card to place
  // @returns {boolean} true when the card was attached
  function postalPlaceAddressCard(card) {
    var view = document.querySelector('#edit-panel .address-edit-view, #venue-edit-general .address-edit-view');
    if (!view) {
      // Nowhere to put it: keep the card out of the way rather than guessing a position.
      if (card.parentNode) card.parentNode.removeChild(card);
      return false;
    }
    var block = view.querySelector('.alt-streets-control');
    // Already exactly where it belongs: touch nothing. `insertBefore` on a node that is
    // already in position still counts as a childList mutation for the observer watching
    // this panel, and that is what made the card strobe while the pointer was over it.
    if (block ? card.nextElementSibling === block : view.lastElementChild === card) return true;
    if (block) view.insertBefore(card, block);
    else view.appendChild(card);
    return true;
  }

  // Which kind of edit panel is open, and the segment or venue it holds.
  // The card is shown for a segment and for a venue: both carry a Waze address and both can sit
  // inside a ward, and the ward polygon decides the code, never the feature type.
  // A GOOGLE PLACE is deliberately not supported. It carries Google's own address text, which
  // is frequently wrong for these places, and there is no way to tell from the panel whether
  // the text on screen belongs to the ward the place sits in - so showing it would put a wrong
  // address in front of a user who copies it straight into WME.
  // @returns {{kind: string, segment: Object|null, venue: Object|null}|null} null when the
  //   selection is not something with an address
  async function postalResolveTarget() {
    var selection = null;
    try {
      selection = await wmeSDK.Editing.getSelection();
    } catch (e) {
      return null;
    }
    if (!selection || !selection.ids || selection.ids.length !== 1) return null;

    if (selection.objectType === 'segment') {
      var segment = null;
      try {
        segment = await wmeSDK.DataModel.Segments.getById({ segmentId: selection.ids[0] });
      } catch (e) {
        return null;
      }
      if (!segment || !segment.geometry || !segment.geometry.coordinates) return null;
      return { kind: 'segment', segment: segment, venue: null };
    }

    if (selection.objectType === 'venue') {
      var venue = null;
      try {
        // Venues are fetched by id, so the call is wrapped: an id the SDK cannot resolve
        // simply means no card rather than a broken render.
        venue = await wmeSDK.DataModel.Venues.getById({ venueId: selection.ids[0] });
      } catch (e) {
        venue = null;
      }
      if (!venue) return null;
      // A natural-feature place (forest, river, canal) gets no card at all - see
      // POSTAL_BLOCKED_VENUE_CATEGORIES. This is a venue-only test: a segment carries no
      // categories, so segment selections are never affected.
      if (postalVenueHasBlockedCategory(venue)) return null;
      var hasGeometry =
        venue.geometry &&
        (venue.geometry.type === 'Point' || (venue.geometry.coordinates && venue.geometry.coordinates.length));
      if (!hasGeometry) return null;
      return { kind: 'venue', segment: null, venue: venue };
    }

    return null;
  }

  // The lon/lat a venue sits at, or null when there is nothing to test.
  // The SDK types a venue's geometry as exactly `Point | Polygon` - there is no third case,
  // and no MultiPolygon - so the shape needs no guessing: a point is its own coordinates, and
  // an area venue is tested from the centre of its ring. Both come from `geometry.
  // coordinates`, which is the same source the map itself draws from.
  // The centroid rather than the first vertex matters for the area case: a ring vertex can be
  // a spike, and a ward polygon must be tested with a point that is really inside the place.
  function postalVenuePoint(venue) {
    var geometry = venue && venue.geometry;
    var coordinates = geometry && geometry.coordinates;
    if (!coordinates || !coordinates.length) return null;

    if (geometry.type === 'Point') {
      var x = Number(coordinates[0]);
      var y = Number(coordinates[1]);
      return isFinite(x) && isFinite(y) ? [x, y] : null;
    }

    // Polygon: coordinates[0] is the outer ring, an array of [lon, lat] pairs. A venue is
    // small (a building or a plot), so the average of the ring's vertices is inside it for
    // any shape an editor could draw, and it is a single pass with no allocation.
    var ring = coordinates[0];
    if (!ring || !ring.length) return null;
    // Closed GeoJSON rings repeat the first vertex at the end; skip the closing duplicate
    // so vertex 0 is not double-weighted in the average.
    var end = ring.length;
    if (
      end > 1 &&
      ring[0] &&
      ring[end - 1] &&
      Number(ring[0][0]) === Number(ring[end - 1][0]) &&
      Number(ring[0][1]) === Number(ring[end - 1][1])
    ) {
      end--;
    }
    var sumX = 0;
    var sumY = 0;
    var count = 0;
    for (var i = 0; i < end; i++) {
      var pair = ring[i];
      if (!pair || pair.length < 2) continue;
      var lon = Number(pair[0]);
      var lat = Number(pair[1]);
      if (!isFinite(lon) || !isFinite(lat)) continue;
      sumX += lon;
      sumY += lat;
      count++;
    }
    return count ? [sumX / count, sumY / count] : null;
  }

  // The street, house number and city to put in the address, per feature type.
  // Both come from the SDK, which is the only place a segment's city exists at all and the
  // same place the editor reads a venue's address from: `Segments.getAddress()` and
  // `Venues.getAddress()` both return an address object with `street`, `city` and `state`
  // (the venue one adds `houseNumber`).
  // A venue's fields are often left untouched, and WME then reports them as "None" - so a
  // venue without a street does not block the parts the ward polygon does know; the card just
  // omits the absent part, exactly as it already does for a nameless street.
  // The venue's own NAME is read as well: it is what a place is, and a venue with no street
  // filled in would otherwise lead the address with nothing.
  async function postalAddressNames(target) {
    var names = { street: '', houseNumber: '', city: '', name: '' };

    if (target.kind === 'segment') {
      var segmentNames = await postalSegmentAddress(target.segment);
      names.street = segmentNames.street;
      names.city = segmentNames.city;
      return names;
    }

    names.name = postalRealName(target.venue.name);
    var venueAddress = await postalVenueAddress(target.venue);
    names.street = venueAddress.street;
    names.houseNumber = venueAddress.houseNumber;
    names.city = venueAddress.city;
    return names;
  }

  var postalUpdateSeq = 0;

  /** Builds and places the card for the current selection (or removes it). */
  async function postalUpdateAddressCard() {
    var seq = ++postalUpdateSeq;
    // Two conditions, ANDed - both must hold or there is no card:
    //   1. the "Show postal card address" switch is on, and
    //   2. a Nepal GIS ward (NP_W_*) KML layer is loaded, which is the only layer the
    //      postal code is read from.
    // So an on switch with no ward loaded shows nothing, and a loaded ward with the switch
    // off shows nothing either. Any card left from the previous selection goes with it.
    // The Lalitpur HN ward group is NOT part of this test: it is a different dataset whose
    // polygons carry none of the fields the code is derived from.
    if (!postalCardEnabled || !postalHasWardLayer()) {
      postalRemoveAddressCard();
      return;
    }

    // Segment or place - both have a Waze address, so both get a card when they resolve.
    var target = await postalResolveTarget();
    if (seq !== postalUpdateSeq) return;
    if (!target) {
      postalRemoveAddressCard();
      return;
    }

    var editPanel = postalEditPanel();
    if (!editPanel) {
      // The panel is rendered asynchronously. Retry briefly rather than giving up, or the
      // card would stay missing until the next selection change.
      if (postalAddressRetry < 5) {
        postalAddressRetry++;
        postalScheduleAddressCard(150);
      }
      return;
    }
    postalAddressRetry = 0;
    // The panel exists now, so it can be watched for the re-render the address editor does.
    postalEnsureAddressObserver();

    // The point the card's ward is picked from: a segment's midpoint, a venue's own position.
    var point = null;
    if (target.kind === 'segment') {
      var coordinates = target.segment.geometry.coordinates;
      var mid = coordinates[Math.floor(coordinates.length / 2)] || coordinates[0];
      point = [Number(mid[0]), Number(mid[1])];
    } else {
      point = postalVenuePoint(target.venue);
    }

    // The ward under that point, then everything read from it - the polygon decides the code
    // for a place exactly as it does for a segment. A place that is not inside a loaded ward
    // has no code to show; it may still have an address worth copying (see below).
    var ward = point ? postalWardAtPoint(point) : null;
    var properties = (ward && ward.properties) || null;

    var names = await postalAddressNames(target);
    if (seq !== postalUpdateSeq) return;
    // The Waze city is read here rather than further down because the address needs it
    // too: the sheet's Waze City Name is the sub-city of the ward, so it is inserted in
    // front of the ward part (see postalSubCityName) when the "Combine the sub-city in
    // the address" switch is on. The sheet lookup is shared with the warning below.
    var cityName = names.city;
    var sheetRow = properties ? postalLookupProperties(properties) : null;
    var subCity = postalSubCity && postalIsSubCity(cityName, sheetRow) ? cityName : '';

    // The ward-derived wording for this feature, or '' when the feature is not in a loaded
    // ward. Shared by the address and the tooltip so the two can never disagree.
    var middle = postalAddressMiddle(properties);
    var code = postalDisplayCode(properties);

    // Google's own address is deliberately NOT read or shown. It is frequently wrong for these
    // places - the example that prompted dropping it was a Google place whose address control
    // read "गढीमाई, मधेश प्रदेश 44400, Nepal" while the ward it actually sits in is Jitpur
    // Simara-2 - and the card exists to be copied into WME's address field, so a wrong address
    // leading it is worse than no card. The ward polygon is the authority, and the SDK's own
    // address fields are the fallback; a Google place that is not inside a loaded ward simply
    // gets the "not inside a loaded ward" note and no address to copy.
    var placeStreet = [names.houseNumber, names.street].filter(Boolean).join(' ')
      || (target.kind === 'venue' ? names.name : '');

    var parts = [];
    if (middle || code) {
      // Everything the ward polygon knows, in the community's order.
      parts = [placeStreet, subCity, middle, code, 'Nepal'];
    } else if (placeStreet || names.city) {
      // No ward, but the feature does carry a Waze address: show that rather than nothing, and
      // let the warning below say why the code is missing.
      parts = [placeStreet, names.city, 'Nepal'];
    }
    var fullAddress = parts.filter(Boolean).join(', ');

    // The card is REUSED and refilled, never rebuilt: rebuilding tore the copy button out
    // from under the pointer (so a click missed and the label flickered) and, because
    // removing and re-adding the card is itself a childList mutation, fed the panel
    // observer into scheduling the next rebuild.
    var card = document.getElementById(POSTAL_ADDRESS_CARD_ID);
    if (!card) {
      card = npwCreate('div', 'npw-address-card');
      card.id = POSTAL_ADDRESS_CARD_ID;
    }

    // ONE compact row: a postal envelope icon, the address, and two icon buttons - copy the
    // address, and write it into the place description. The ward/code detail is a tooltip
    // rather than a line of its own, which is what keeps the whole thing to a single line
    // above the address inputs.
    var row = card.querySelector('.npw-address-row');
    if (row) {
      // Only the text is written - the row and its buttons stay exactly where they are.
      row.querySelector('.npw-address-value').textContent = fullAddress;
    } else {
      row = npwCreate('div', 'npw-address-row');
      // An icon instead of the word "Postal": less width, and it means the same thing in
      // any editor language. Inline SVG (static markup, no data interpolated) so it
      // inherits the accent colour through currentColor - an emoji would not.
      var icon = npwCreate('span', 'npw-address-icon');
      icon.title = 'Postal address';
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML =
        '<svg viewBox="0 0 16 16" width="13" height="13" focusable="false">' +
        '<rect x="1.4" y="3.4" width="13.2" height="9.2" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.3"/>' +
        '<path d="M2 4.3 8 8.6l6-4.3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>' +
        '</svg>';
      row.appendChild(icon);
      row.appendChild(npwCreate('span', 'npw-address-value', fullAddress));

      // The two action buttons are ICONS rather than words, so they mean the same thing in
      // any editor language and take a fixed amount of width. The icons are the only part of
      // these buttons' faces that change, so the swap-and-restore helpers below only touch
      // innerHTML - never the button's layout.
      var COPY_ICON =
        '<svg viewBox="0 0 16 16" width="13" height="13" focusable="false">' +
        '<rect x="5.4" y="5.4" width="8.4" height="8.4" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.3"/>' +
        '<path d="M10.6 5.4V3.6a1.2 1.2 0 0 0-1.2-1.2H3.6a1.2 1.2 0 0 0-1.2 1.2v5.8a1.2 1.2 0 0 0 1.2 1.2h1.8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>' +
        '</svg>';
      var DESC_ICON =
        '<svg viewBox="0 0 16 16" width="13" height="13" focusable="false">' +
        '<path d="M3.4 2.4h6l3.2 3.2v8a1 1 0 0 1-1 1H3.4a1 1 0 0 1-1-1v-10.2a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>' +
        '<path d="M9.2 2.6v3.2h3.2M5 9h6M5 11.2h4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>' +
        '</svg>';
      var OK_ICON =
        '<svg viewBox="0 0 16 16" width="13" height="13" focusable="false">' +
        '<path d="M3.4 8.4l3 3 6.2-6.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
        '</svg>';

      var copyBtn = npwButton(null, '', 'Copy this address to the clipboard', 'primary', 'npw-address-copy');
      copyBtn.innerHTML = COPY_ICON;
      copyBtn.setAttribute('aria-label', 'Copy this address to the clipboard');
      row.appendChild(copyBtn);

      // Writes the SAME text the copy button copies into the selected place's description.
      // Only ever offered for a venue (the button is hidden for a segment - see below); the
      // SDK updateVenue() call is the write path, and is gated on the description being
      // empty so it can never silently destroy text an editor already typed.
      var descBtn = npwButton(null, '', 'Put this address in the place description', 'primary', 'npw-address-copy');
      descBtn.innerHTML = DESC_ICON;
      descBtn.setAttribute('aria-label', 'Put this address in the place description');
      descBtn.setAttribute('data-npw-address-desc', 'true');
      row.appendChild(descBtn);

      card.appendChild(row);

      // "Copied" / "Done" feedback is an icon swap, not a text change, because the buttons
      // have no text. Bound once on the shared row, and the address is read from the card at
      // click time rather than closed over, so a refilled card can never be acted on stale.
      var flashIcon = function (btn, restore) {
        btn.innerHTML = OK_ICON;
        setTimeout(function () {
          // Only restore a button still showing this result, so a slow action cannot
          // overwrite the face of a card that has since been refilled.
          if (btn.innerHTML === OK_ICON) btn.innerHTML = restore;
        }, 1500);
      };

      copyBtn.addEventListener('click', function () {
        var value = card.querySelector('.npw-address-value');
        value = value ? value.textContent : '';
        if (!value) return;
        navigator.clipboard.writeText(value).then(function () {
          flashIcon(copyBtn, COPY_ICON);
        }).catch(function (e) {
          // writeText REJECTS rather than throws, so the catch belongs on the promise.
          console.warn(scriptName + ': clipboard copy failed', e);
        });
      });

      descBtn.addEventListener('click', async function () {
        var value = card.querySelector('.npw-address-value');
        value = value ? value.textContent : '';
        if (!value) return;
        var target = await postalResolveTarget();
        // The button only exists next to a place's address editor; a segment has no place
        // description, so a segment selection simply does nothing here.
        if (!target || target.kind !== 'venue') return;
        var venueId = target.venue.id;
        try {
          if (!(await wmeSDK.Editing.isEditingAllowed())) {
            WazeToastr.Alerts.warning(scriptName, 'Editing is currently disallowed in WME.', false, false, 4000);
            return;
          }
          if (!(await wmeSDK.DataModel.Venues.hasPermissions({ venueId: venueId, permission: 'EDIT_PROPERTIES' }))) {
            WazeToastr.Alerts.warning(scriptName, 'You do not have permission to edit this place.', false, false, 4000);
            return;
          }
        } catch (e) {
          console.warn(scriptName + ': could not verify venue edit permissions', e);
        }
        var current = target.venue.description ? String(target.venue.description).trim() : '';
        var writeDescription = async function () {
          try {
            await wmeSDK.DataModel.Venues.updateVenue({ venueId: venueId, description: value });
            flashIcon(descBtn, DESC_ICON);
          } catch (e) {
            console.warn(scriptName + ': could not write the place description', e);
            try {
              WazeToastr.Alerts.warning(scriptName, 'Could not write the place description: ' + (e.message || e), false, false, 5000);
            } catch (toastErr) {
              // ignore
            }
          }
        };
        if (!current) {
          await writeDescription();
          return;
        }
        // Never overwrite text that is already there without asking - the description is
        // hand-written editor content, and this button is one click next to a refill.
        try {
          WazeToastr.Alerts.confirm(
            scriptName,
            'This place already has a description. Replace it with the postal address?',
            function () { writeDescription(); },
            function () {},
            'Replace',
            'Keep'
          );
        } catch (e) {
          // Toastr unavailable: leave the description alone rather than clobber it.
          console.warn(scriptName + ': WazeToastr confirm failed', e);
        }
      });
    }
    // The description button is only meaningful for a place - a segment has no description
    // field. The row is built once and reused across selections, so the button is shown or
    // hidden here, on every pass, rather than being added and removed with the card.
    var descBtnToggle = card.querySelector('[data-npw-address-desc]');
    if (descBtnToggle) descBtnToggle.style.display = target.kind === 'venue' ? '' : 'none';
    // Only the warning lines are rebuilt; the row above is left where it is.
    card.querySelectorAll('.npw-address-warn').forEach(function (warn) {
      warn.remove();
    });

    // The tooltip is written only on a real change: reassigning title on the card under the
    // pointer re-opens its tooltip, which reads as a flicker even though nothing moved.
    var tooltip = '';
    if (properties && properties.postal_code) {
      var stateLabel = postalStateNameOf(properties) || properties.postal_state || '';
      tooltip =
        (target.kind === 'venue' ? 'Place — ' : '') +
        'Ward ' +
        (properties.ex_new_ward_n !== undefined && properties.ex_new_ward_n !== null
          ? properties.ex_new_ward_n
          : '?') +
        ' — city code ' +
        properties.postal_code +
        (properties.postal_ward_code ? ' — ward code ' + properties.postal_ward_code : '') +
        (stateLabel ? ' — ' + stateLabel : '');
    } else {
      // Worth the extra line only when there is nothing to show: without it an absent
      // code would just look like a broken card.
      card.appendChild(
        npwCreate(
          'div',
          'npw-address-warn',
          (target.kind === 'venue'
            ? 'No postal code: this place is not inside a loaded ward polygon. '
            : 'No postal code: this segment is not inside a loaded ward polygon. ') +
            'Tick the Ward level in the ' +
            'Layers tab and zoom in to 14+ (see the Postal Codes card in Settings).'
        )
      );
    }
    if (card.title !== tooltip) card.title = tooltip;

    // The Waze city is reported as a CHECK against the sheet, and never decides the code.
    // Both values were already read above; only the sub-city DECISION is shared, and the
    // sentence itself is deliberately not gated on the "Combine the sub-city" switch,
    // because the disagreement is worth knowing about either way.
    if (postalIsSubCity(cityName, sheetRow)) {
      card.appendChild(
        npwCreate(
          'div',
          'npw-address-warn',
          'Waze city is "' + cityName + '" but the sheet lists "' + sheetRow.wazeCity + '" for this ward.'
        )
      );
    }

    // Inside the address view for either panel type - see postalPlaceAddressCard.
    postalPlaceAddressCard(card);
  }

  // The edit panel is rendered asynchronously after the selection event, so every pass
  // is deferred - and debounced, because a multi-click selection change fires it often.
  // A call WITHOUT a delay is a fresh trigger (and clears the retry budget); the internal
  // retries pass an explicit delay so they do not reset it.
  function postalScheduleAddressCard(delayMs) {
    if (delayMs === undefined) postalAddressRetry = 0;
    clearTimeout(postalAddressTimer);
    postalAddressTimer = setTimeout(function () {
      postalAddressTimer = null;
      Promise.resolve(postalUpdateAddressCard()).catch(function (e) {
        console.warn(scriptName + ': could not build the postal address card', e);
      });
    }, delayMs === undefined ? 150 : delayMs);
  }

  // Opening the address editor on an already-selected segment is WME's own business, and it
  // re-renders the panel without changing the selection or opening the editor - so no event
  // the script subscribes to fires, and the card keeps whatever position the previous
  // render gave it. Watching the panel's subtree closes that gap: any re-render re-runs the
  // placement, which is idempotent (the card is only ever inserted before the
  // alternate-addresses block, and WME removing or replacing that block simply lets the
  // observer put the card back).
  //
  // The callback does no DOM work of its own - it debounces into postalScheduleAddressCard -
  // so the observer can never feed itself into a loop, and the node count is never read.
  var postalAddressObserver = null;
  var postalObservedPanel = null;
  function postalEnsureAddressObserver() {
    if (typeof MutationObserver !== 'function') return;
    if (postalAddressObserver && postalObservedPanel && document.contains(postalObservedPanel)) return;
    if (postalAddressObserver) {
      postalAddressObserver.disconnect();
      postalAddressObserver = null;
      postalObservedPanel = null;
    }
    var target = postalEditPanel();
    if (!target) return;
    postalObservedPanel = target;
    postalAddressObserver = new MutationObserver(function () {
      postalScheduleAddressCard(60);
    });
    postalAddressObserver.observe(target, { childList: true, subtree: true });
  }

  // Function to create a feature-layer SDK layer. Today this is the LMC ward address
  // points and boundary; any future importer (KML, GPX, ...) that produces GeoJSON
  // features can call it with its own layer name and type.
  async function createGeoJSONLayer(geojsonData, layerName, wardNo, layerType) {
    try {
      layerType = layerType || 'buildings';

      // Register this layer's mutable style state before the SDK builds the style
      // context: the getters close over it, so the Style Settings card can restyle the
      // layer later with redrawLayer() alone.
      writeLayerStyleState(layerName, resolveStyleValues(rawStyleValues(layerName)));
      applyLayerStyleAugment(layerName);

      console.log(`${scriptName}: Creating ${layerType} SDK layer for Ward ${wardNo} (${geojsonData?.features?.length || 0} feature(s))`);

      // Ensure we have valid GeoJSON
      if (!geojsonData || !geojsonData.features || geojsonData.features.length === 0) {
        throw new Error('No features in GeoJSON data');
      }
      
      // Parse GeoJSON - convert string to object if needed
      const geojson = typeof geojsonData === 'string' ? JSON.parse(geojsonData) : geojsonData;
      
      console.log(`${scriptName}: Processing ${geojson.features.length} features from GeoJSON (Z-coordinates stripped & cloned)`);
      
      // Build SDK features with freshly cloned coordinates (2D) and properties so in-place
      // shifting or label annotation never mutates any caller-owned or cached source objects.
      const sdkFeatures = [];
      geojson.features.forEach((feature, index) => {
        if (!feature || !feature.geometry || !feature.geometry.coordinates) return;
        const geometry = {
          type: feature.geometry.type,
          coordinates: removeZCoordinates(feature.geometry.coordinates),
        };
        const properties = Object.assign({}, feature.properties || {});
        if (layerType === 'buildings') {
          // Create a custom label by filtering out null/undefined values
          const labelParts = [];
          if (properties.metric_num !== null && properties.metric_num !== undefined) {
            labelParts.push(properties.metric_num);
          } else {
            // If metric_num is not available, skip the rest
            properties.custom_label = '';
          }
          if (labelParts.length > 0) {
            if (properties.rd_naeng !== null && properties.rd_naeng !== undefined) {
              labelParts.push(properties.rd_naeng);
            }
            if (properties.rd_nanep !== null && properties.rd_nanep !== undefined) {
              // Convert Preeti font to Unicode
              const unicodeText = typeof preeti === 'function' ? preeti(properties.rd_nanep) : properties.rd_nanep;
              labelParts.push(unicodeText);
            }
            if (properties.tole_ne_en !== null && properties.tole_ne_en !== undefined) {
              labelParts.push(properties.tole_ne_en);
            }
            properties.custom_label = labelParts.join('\n');
          }
        } else if (layerType === 'ward') {
          // Nepal GIS ward KML. GeoKMLer prefixes every <SimpleData> name with "ex_",
          // so the ward title is ex_Address ("Bhaktapur-9, BHAKTAPUR, BA"). The label
          // comes from custom_label, which is what buildLayerStyleContext reads.
          const wardTitle = properties[NP_GIS_LABEL_FIELD];
          properties.custom_label =
            wardTitle === null || wardTitle === undefined ? '' : String(wardTitle);
        }
        // Annotate postal codes for any joinable local-unit feature (both wards and
        // municipalities) when the sheet is already in memory; postalApplyToLoadedLayers()
        // backfills if the sheet arrives later.
        postalAnnotateFeature(properties);
        // Precompute the bbox the view windowing compares against (see windowLayerFeatures)
        const featureBboxBox = lmcBboxOfCoordinates(geometry.coordinates);
        if (featureBboxBox) properties.__bbox = featureBboxBox;
        sdkFeatures.push({
          id: layerName + '_' + index,
          type: 'Feature',
          geometry: geometry,
          properties: properties,
        });
      });

      console.log(`${scriptName}: Prepared ${sdkFeatures.length} SDK features (Z-coordinates removed)`);

      if (sdkFeatures.length === 0) {
        throw new Error('No valid features could be parsed from GeoJSON');
      }
      const existingGeoOffset = geoJsonLayerOffsets[layerName];
      if (existingGeoOffset && (existingGeoOffset.x || existingGeoOffset.y)) {
        translateGeoJsonFeatures(sdkFeatures, existingGeoOffset.x, existingGeoOffset.y);
      }
      
      // Declarative SDK styling. The structure comes from the layer type and every
      // value from the layer's style state (see buildLayerStyleRules /
      // buildLayerStyleContext), which is what the Style Settings card drives.
      const layerConfig = {
        layerName: layerName,
        zIndexing: true,
        styleRules: buildLayerStyleRules(layerType),
        styleContext: buildLayerStyleContext(layerName, layerType),
      };

      await wmeSDK.Map.addLayer(layerConfig);

      // Bulk load - the GeoJSON was already parsed, so validation is skipped on purpose.
      // With the view filter on, only the features inside the padded view go on the layer
      // now; windowLayerFeatures() then tops the layer up as the map is panned.
      const initialViewBox = lmcViewFilterEnabled ? await paddedViewBox() : null;
      const featuresOnLayer = initialViewBox
        ? sdkFeatures.filter(function (feature) {
            const box = featureBbox(feature);
            return !box || lmcBboxesIntersect(initialViewBox, box);
          })
        : sdkFeatures;
      if (initialViewBox) {
        const initialLayerIds = {};
        featuresOnLayer.forEach(function (feature) {
          initialLayerIds[feature.id] = true;
        });
        lmcLayerWindows[layerName] = { box: initialViewBox.slice(), ids: initialLayerIds };
      } else {
        delete lmcLayerWindows[layerName];
      }
      if (featuresOnLayer.length > 0) {
        await wmeSDK.Map.dangerouslyAddFeaturesToLayerWithoutValidation({ features: featuresOnLayer, layerName: layerName });
      }
      await wmeSDK.Map.setLayerVisibility({ layerName: layerName, visibility: true });
      console.log(`${scriptName}: Added ${featuresOnLayer.length} of ${sdkFeatures.length} features to SDK layer ${layerName}`);

      // z-index based on layer type - boundaries below buildings
      await wmeSDK.Map.setLayerZIndex({
        layerName: layerName,
        zIndex: layerType === 'boundary' ? ZIndexes.popup + 5 : ZIndexes.popup + 10,
      });

      // Store reference for cleanup and shifting
      loadedGeoJSONLayers.push({
        name: layerName,
        sdkFeatures: sdkFeatures,
        wardNo: wardNo,
        layerType: layerType,
      });

      // A ward polygon has just landed: the address card can now resolve a code, so it is
      // rebuilt straight away (it is hidden while no ward is loaded - see postalUpdateAddressCard).
      postalNotifyWardLayersChanged();

      // Update layer selector dropdown
      updateGeoJsonLayerSelector();
      
    } catch (error) {
      console.error(`${scriptName}: Error creating GeoJSON layer:`, error);
      WazeToastr.Alerts.error(
        scriptName,
        `Failed to create GeoJSON layer: ${error.message}`,
        false,
        false,
        5000
      );
      throw error;
    }
  }

  // "Clear auto-loaded layers" lives on the ward group card (clearLmcViewportLayers),
  // which removes every loaded feature layer through removeLmcLayer().

    function scriptupdatemonitor() {
  if (WazeToastr?.Ready) {
      // For GitHub raw URLs, we need to specify metaUrl explicitly (same as downloadUrl for GitHub)
      const updateMonitor = new WazeToastr.Alerts.ScriptUpdateMonitor(
        scriptName,
        scriptVersion,
        downloadUrl,
        GM_xmlhttpRequest,
        downloadUrl, // metaUrl - for GitHub, use the same URL as it contains the @version tag
        /@version\s+(.+)/i, // metaRegExp - extracts version from @version tag
      );

    // Check immediately on page load, then every 2 hours
    updateMonitor.start(2, true); // checkImmediately = true

    // Show the update dialog for the current version
    WazeToastr.Interface.ShowScriptUpdate(scriptName, scriptVersion, updateMessage, downloadUrl, forumURL);
  } else {
    setTimeout(scriptupdatemonitor, 250);
  }
}
  async function bootstrap() {
    try {
      wmeSDK = unsafeWindow.getWmeSdk({
        scriptId: 'nepali-gis-layers',
        scriptName,
        mode: 'async',
      });
      console.log(`${scriptName} initialized (async SDK mode).`);
      scriptupdatemonitor();
      if (await wmeSDK.State.isReady()) {
        await init();
      } else {
        await wmeSDK.Events.once({ eventName: 'wme-ready' });
        await init();
      }
    } catch (error) {
      console.error(`${scriptName}: Failed during bootstrap`, error);
    }
  }

  if (typeof unsafeWindow !== 'undefined' && unsafeWindow.SDK_INITIALIZED) {
    unsafeWindow.SDK_INITIALIZED.then(bootstrap).catch(function (err) {
      console.error(`${scriptName}: SDK_INITIALIZED rejected`, err);
    });
  } else {
    console.warn(`${scriptName}: unsafeWindow.SDK_INITIALIZED is undefined`);
  }
  /*
   * The version history used to live here as a ~350-line comment block. It now lives in
   * CHANGELOG.md next to this script - nothing read it at runtime, and the update dialog
   * is driven by @version, not by that text.
   */
})();