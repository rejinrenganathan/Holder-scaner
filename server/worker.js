// Holder Scan API — accounts, sign-in, owner dashboard (public version, build 2)
// Runs on a Cloudflare Worker with a D1 database bound as DB. Setup steps: server.html in this repo.
//
// Sign in with a Solana wallet: the app asks for a one-time message (nonce), the wallet signs it
// (no transaction, no fee), and the Worker checks the signature. Then it hands out a session token.
// Owner dashboard: open <this worker's address>/owner
//
// Plan payments (build 8): the app asks for a payment (/api/pay/start) and gets a one-time reference key. The wallet sends exactly
// the plan price to the payment wallet with that key attached. The server finds the transfer by the key on Helius, checks recipient,
// exact amount, confirmation and that the signature was never used before, then turns the plan on. A cron re-checks every 5 minutes.

const API_V = 45;
// Owner wallet(s) — always allowed into the dashboard. More owners can be added in Site control.
const OWNER_WALLETS = 'CZQkA9JszBPP7x2LescrtZwh1LGoxZwnW68wLbdFPz93';
// Sites allowed to call this API from a browser
const ORIGINS = ['https://rejinrenganathan.github.io'];
const APP_URI = 'https://rejinrenganathan.github.io/Holder-scaner/';
const OWNER_PAGE = 'https://rejinrenganathan.github.io/Holder-scaner/server/owner.html';
const LAB_PAGE = 'https://rejinrenganathan.github.io/Holder-scaner/lab.html';
const NONCE_TTL = 10 * 60;          // a sign-in message is valid for 10 minutes, once
const SESSION_DAYS = 30;            // stay signed in for 30 days
const FRESH_SIGNIN = 15 * 60;       // changing payment wallet / owners needs a sign-in from the last 15 minutes
// home-screen icon for the owner dashboard (PNG, base64)
const ICON_512 = 'iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAIAAAB7GkOtAAAIFUlEQVR42u3dsY0aQRiG4R+LaMU1cAXQAzUcgasgJ0KiACRHzl3FBbgGeqAAN0ADzn3Clk5mmJ3veWLbLGP5f3dmD7OYplUBkOeLJQAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAIA2lpYAWF+2LV/uujlb8x4spmllFcDcfwolEAAga+4rQXkGAJj+PV+VHQBg9NsK2AEApr/rFADA9He1AgCYp65ZAACTVAMEADBDNUAAABAAwO2zTYAAAOamBggAAAIAgAAA5cyknAIJAAACAIAAABVyWuIUSAAAEAAABAAAAQBAAAAQAAAEAAABABAAAAQAAAEAQAAAEAAABAAAAQBgdpaWAGjg+7cff/8F+8POKgkAkDL07/1iMRAAIGL03/vtMiAAQMrcv/enKUF5CAzkTP82f3K4xTStrAKUL0+fw4B+e3/1V2wHAIx/4//Rz6+/LLgAAHHTXwMEAMid/hogAEDu9NcAAQByp78GCACQO/01QACA3OmvAQIA5E5/DRAAAAQACLv9twkQACB3+muAAAAgAAAIAFAx/xuzUyABAEAAgLAvY7EJEAAABAAAAQBAAIAa9dvYPQYQAAAEAAABAEAAAAQAAAEAQAAAEAAABAAAAQBAAIBB7Q+72V3z2/urvzgBAEAAABAAAAQAqMEeA3gAIAAACAAQswlw+y8AAAgAAAIA1NCnQM5/PmExTSurwDiOt6Yvd3rpbQHWl23lfUe86f85S0uAuf8fXre/EoAdAOZ+Re0JHroD6HMT4Pa/PAPA9HdVlfcwwPS3A8DoL1uBNjuArvYBpr8dAKa/60zcB5j+AoDp72oTG2D6CwCmv2tObIDpLwCY/q48sQGmvwBg+rv+xAaY/uWDYECHDXjojwbtD7vr5myp7QBw++9dZG0F5vjd9OVzAGBuVtsPB7T5HEA1+aDAH3PfDqAcAQHDHwq55RcAYJxDoX/GwNAvR0BQY5+bP/gUqJMjoEdwBFQeAgMgAAAIAOX8x/sCAQBAAAAQAAAEAAABABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAABAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAAABAEAAAAQAAAEAQAAAEAAABAAAAQBAAAAQAAAEAIAuLS1Bp463pi93erHkIAAkzf2Pr6sEIABEzH0lgPIMANN/FlcF2AEY/e0uz1YA7AAIvcW2FQABIHeqagAIALnzVANAAMidpBoAAkDuDNUAEAAABICw22ebABAAcuemBoAAACAAAAgAFXBm4hQIBAAAAQBAAKiA0xKnQCAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACACAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACACAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAADRzevG+rFuz93XdnIdctlHflwAAIAAACIBdv3dk3cppSTn/EQAABAAAAbD3D3gv1q3Sz0yc/wiAf//B78K6Bc9N018AABAAt4GZ12/dIm+f3f4LgAa4cuuWOENNfwHQANds3RInqekvABrgaq1b4jw1/QVAA1yndUucqqZ/S4tpWlmFJzvejDDr1sz6sjX6sQMwL2Z+o23dBpqzpr8dAB3c1c70h22s2zx3A+a+ANDBRBvmf1ywbnMogbkvAACUZwAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgCAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACACAAAAgAAAIAAACAIAAACAAAAgAAAIAgAAAIAAACAAAAgDAE/wGYl1MevfecT0AAAAASUVORK5CYII=';
const ICON_180 = 'iVBORw0KGgoAAAANSUhEUgAAALQAAAC0CAIAAACyr5FlAAANEklEQVR42u2dbYxdxXnH/8/MnHPu2+5d7zsYYxsb2xAXDA6CQCBJBaS0hBKTQEOTVn355FSK2rSq+iX91jRqpEqNolaoQo3aJG2VQkSAJgIMCUkIJJgE+QUvBgMGm921d+/e93POzDz9sDSkFXv3evf6Xvvu89P9eHfP1ZnfmXnmmTnzUC5XgCC8F0pugSByCCKHIHIIIocgcggihyByCCKHIHIIIocgiByCyCGIHILIIYgcgsghiBzCeY6RW9DFJ5Ha+ppnkWPNQEQKbNnXUjDQwhAGiFRWkyb2DBY5+lsMTb7pXGp1IcpdPQqFVk1OxKmPXyrZeqKiQAWKe9qLiBxn1wxbSTKXDA596pL8dePR1gEQtexiwJabL5VqP5qZ+8Yr9u26HgjZ9cwPklcTzqYZ8dCdmyf/6gozmfV1y7FH66GCASLKaJXTybHqyS/sr3z/hBmIeuWHDoJQGvJsxJ6+mq7bs2n9311DWrmFBMwgauMDpN5XrR6OirdtaB4sxS+XKaN7En+IHGclP8Cxz2wvXvTV6+GYE09GtR5Q/n8Aq4ljR5HOf2C88t23fNWSJslz9MnshFM3uneHKhgfe6yoXckoX0/DDfmRP7zUxykpkaMf1IBPnJnM53aN+PqqnnjSytdt/rpxUwjZMkjkON/dUOQTl792LFif48SvqkUJHLtw62DmimHfdOh65yFynAUYKmc605YMCoiyBswyrPQLHUxecc8S6pIEO5eGJCZiAgEMJmZiSZ+LE0RMrDg1qTUpmEBsbBDYgDwRk8ixVnMiXqdBnARJkIbjcxNj8xNWW+PM9MjJU+tm0ijJ6IKGFjnWnhmsqrnyxOnJK4+8/4YXbhpeGC1Wh5zy2qvSwPzpodmndz15cPeBKSqpXkSHIkfvUmWMeqb+4Z/esufx31lXHrE6TY2tZWvExMTZOLfprS1bj22fe37+H8k/hPsKXPRwkPT5+Z7nyO4cHrjlQt9wS2U2iamaq3z8ibt/76E/ZoVG1PDaA0ysCERMnrwzLo7iTCW6tbinhurzJ56Mgmw3d3mIHD2QQ7FqRPWP77vnrsfuLRfKTKxYEehXNwItrsIpVk67JscfvuiOqqvun34yMt3zQ/Ic3UZ7Xc1Wbnr+5k9+73cr+bLyqvV8ZNGbhXjhz3d/+eaN99SSBU1G5OhHmOIgHp+7YM/j99RytTanqQQCUEsbn73ySyO5CxLfPIM1XpHjPJqepEGy66XdwwsjVqft5zAUqdg11xc2Xjf50cTG3Zm8iBxd7jhckIbX//ym1KTE6gyX4cixu33z7yuluCtLLSJHNxfzKTV2fG5ipDRqTXqmqU+CSlxyYeGSidyG1McEEjn6Kk2e6nRsfqJYHXLKrWAPUcrJWG79ZG5j6mMikaPvOg+r7QrMeHdk8an1CUEC0j7c6QHtjPJ6pX/OWgVGhd1JdYgc3YxGOXRmZuTkwsC8duZMV1uZOVDRTP34idqrocp0ISZVa76bV8t/OtSHM9hYc2po5tTQrHEBzvDpZ/hQBW9WXpltnDAq6kLnsVYX3pQGCDaGt8s0PQMmhArAHuxXHZPqNKj/8Oqntr1+WTOqE+szG1NIf+fV+7331JV9g2YNroaCFBoL8EBxEtkhcIu3mxkEVN5GtYRQIxyAt6u5uFc+TKMXt70wu266UB902rY5ofXsMzr7evnl56afCE3k4SFL9h1fFoO3SCrYcScuvwNbbkZ+Eh5LZqOZoRhzU5h6FAe+jTeeQa4I9lh5l85hGp5aN/2tW7+x99//rJxf+GV2vPWAQkQZk/nKL/5ivjFTCIuOLWRVtsNm2Bg6wp3/jNv+BhdfhaAI1tAaSi3x0YDG4DguvQFX3AtSOPoYTNAiCll2VZaJoyRzbMPRRqa2+/C1aRCDWvnhyRNRIRj44k/3fvfY1wfComMnS/adjj3ZQWdw74O4+rdRs0g9uL18gWPEDirCr30EahBTj8KES3Ue7SzZM3GYRgcu/UUcNt9/8ANeO6vt/66w0S+/w8Re+dBGeVX42+f3PnDknwai7pmxluRQGnEdv/UPuOYulGLoELT4/mobHyIoBWY0LS67Aadew/HnEGbfMyZsc7MPE2fSzOFLDpwYP77l+Lbh8rD2ZtGGxWsaZ6I0EzWj0xtPf/Ho3keeu38gP9RNM9ZMzEEazQo234hr/wgVCxOtMJJVGg2Pm7+EqUeQVKH0auYMnnyukf/JlT88sunQzqNXfXD/h8bmJ4bKw1455fVc8dTs8PQPdu176arDL372eznkHTnIHtKzMkNxHts+BkOIV5G2IAXrMDyKi2/AoW8jO4jVPcpe+Xy9UM/Wnr563492PTVaGhtZGLXKGa9n183MFU97dtmoUOBiGZXu7zE2a+PVZotcEdvvQAqQ6oBq7/sEDj3YkR/nldfO5G3AxKWB+VPrZhY3GBsbZOIMOVCou7yveI31HOwRZJEbBqMD6U4G8hOdTasvvtxmnAlcsJh1YTATs2LVu3Pj1kyeg3mV+av/O39Jz9Liy2JSnCGH1HZ/fOlgECMnGAuQ460FQeQQRA5B5BBEDkHkEEQOQeQQRA5B5BBEDkEQOQSRQxA5BKyRzT7U9n4sYa3IQe9s5vZpW1/WAZjBTpqw3+VQGi5FvQIF5EeX6RQIcClqJWggGlzcbSkN2adyKINGCbkxvG8PdtyJiz/Ychswg4C4jKlHceQ7eHUfTAQdrv79d+Hck0Np1EvYcgtu/zI2XAEHtLMLeHACF3wON34O+/8Nj34ezXkEWfGjv+RQGs0KdtyOTz8IY1Cx75yP0E40mngAuPbTGNmOf/0Ykgq0lvGlX6aypJA2MLoNn3oAMGg6aAOl26vMq6AMlMFCgq3XYM/XYBsASXP2jRwEm+I3/h7ZANZBregMNROikmLnR3HlZ9CorvCfCOeWHERI6xjejE03ImEotbq8COPyuwAvnUd/yKGQpth2Owp52NU1qtJICJs/hJEtSBtr5HWj/h5WCAwMbQLxqnOdBA9ki8iPwafSefTL2opLOtaW77wKK2b0jRydHAJIzJBVWUHkEEQOQeQQRA5B5BBEDkHkEASRQxA5BJFDEDkEkUMQOQSRQxA5BJFDEDkEQeQQRA5B5BBEDkHkEEQOQeQQRA5B5BBEDkEQOQSRQxA5BJFDEDkEkUMQOQSRQxA5BJFDEDnkFggihyByCP0iB5+3l+O1ULtS9bi6Gzp4urVa5iht0t375Zo6dto2AYrWWjEeoFE6k0KyLf9VGiOtLekHEVyKpALqxEP97i9fuo5DNYXlDvhB4NRzzfakVEiP5GAPozH1MBoJ9Op+AzsEjDd+gtlDCHLvVQaQoQLUSph6BAGvuk4ggz0O/9dSR/GzZxXq2rOz6Vs1CtSqVGRQRsdT5caLcyqr4XnNyBHkMH0AJw8gAPwqagd7D0OYehjWL/l4MUMTjjwER6s1wyiUK3jtBwgy713ymKFCbWfq9f2nVd6wW3mLsvUqa2rPzLh6Qpq6H8eoHpclf+wvAQJhhQ+0S5EP8PpB/Ow+ZAtLSsYO0QBeeQov/AcGDGyyQjNciqzCvr9G+SRMuFQxSmamQM9+9bBfSFWksCI/2HpVCJLXqnP3T+lMwL4HIa4OgrBnUxUTYvYw4iZ23gpPsBbUZhEWBnt4h1yAhRl88xMovwkTtoonFgeBY0/h4l/H5EWIU/DitaitSj/sAMKgwY//BU98AWGulc0MCpR9u5G+WRv8zYugiZuOqO36Mp7Zsh4MuOne+tNnm0cWKGN6Mv3poRwAGEEWR59ArYxN12EgBxDccnEcA4oQKmQ1jv8c37wbJ/cjM7h8XXtlEJdx6AGM7MT67QgUHIHbuJwhZBUAfP8rePhPYKLlm5mhMrp+4HRytJq/ZjS4MA8AjpdvYwLljC5GySuVNz//bO2ZaTMQwvdmZky5XKH35cprJay/Crs/gy23YWwHGC2qlYMAm+D4MzjyMH52H5IaogF4227hQZfAJdj1B7j8Dmy8CbmhVlUlGVBA6Q28+jhe/BaO/DdygwC3Wd2YNNlKEm0oDN29OX/9eGZ7Eapl6EBg65sHS9Wnp0v/ecyeauqBYDVRy/kvx6IfSRWJRaGIscvALe0gQlLHzAFYj2wepM8sXlkcShplABi7FPkROG4ZyQLzb6B0EpqQKbZr4a/44WPnE6uzQbR1cJkuh8Cpj18u+9TqTACjetVnnEtyLD7TpOBS2EZbXw5yIAXvVpi3WCxPnDbaamwdwYRgLD9yLTVSKGLHvunaUZcymhSx556nWc8ZOd69kdTuZLgzFQjbC0g70lCq3YD0HGkMg3OLdofzjhUc7ebj6VnWVgTIqqwgcggihyCIHILIIYgcgsghiByCyCGIHILIIYgcgsghCCKHIHIIIocgcggihyByCCKHIHIIIocgcggih9wCQeQQRA5B5BBEDkHkEEQOQeQQRA5B5BBEDkEQOQSRQxA5hLPI/wDnljMhmNJJxwAAAABJRU5ErkJggg==';
const SOL_MINT = 'So11111111111111111111111111111111111111112';

const PLANS = { m1: { name: '1 month', days: 30 }, m3: { name: '3 months', days: 90 }, m6: { name: '6 months', days: 180 },
  m12: { name: '12 months', days: 365 }, lifetime: { name: 'Founder lifetime', days: 0 } };
const DEFAULTS = {
  site_live: '1', signups: '1', payments: '0', founder: '1', alerts: '1', announce: '',
  prices: JSON.stringify({ m1: 2, m3: 5, m6: 9, m12: 15, lifetime: 30 }), founder_max: '100',
  free_tokens: '4', free_wallets: '5', paid_wallets: '0', devrules: '', botrules: '',
  rx_swaps: '1', rx_creates: '1', rx_xfers: '1', rx_min_sol: '0.05', rx_supply: '1', rx_supply_on: '1', rx_min_on: '1', rx_types: 'trade', bot_watch: '0', bot_del_days: '7', fl_on: '1', fl_hr: '50', fl_day_on: '1', fl_day: '25000',   // paid_wallets 0 = unlimited
  pay_wallet: OWNER_WALLETS.split(',')[0], owner_wallets: OWNER_WALLETS, owner_emails: '', google_client_id: '',
  hook_id: '', hook_secret: '', hook_url: '', hook_count: '0', hook_synced: '0', hook_err: '', hook_dirty: '0', lps: '{}', lp_seen: '{}', rules: '{}'
};
const PUBLIC_KEYS = ['site_live', 'signups', 'payments', 'founder', 'alerts', 'announce', 'prices', 'founder_max', 'free_tokens', 'free_wallets', 'paid_wallets', 'pay_wallet'];
const SENSITIVE = ['pay_wallet', 'owner_wallets', 'owner_emails', 'google_client_id'];
const KEY_NAMES = { helius: 'Helius', stracker: 'Solana Tracker', birdeye: 'Birdeye' };

// ---------- helpers ----------
const now = () => Math.floor(Date.now() / 1000);
const dayOf = (t = now()) => new Date(t * 1000).toISOString().slice(0, 10);
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58decode(s) {
  if (typeof s !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return null;
  let n = 0n;
  for (const c of s) n = n * 58n + BigInt(B58.indexOf(c));
  const out = [];
  while (n > 0n) { out.unshift(Number(n % 256n)); n /= 256n; }
  for (const c of s) { if (c !== '1') break; out.unshift(0); }
  return new Uint8Array(out);
}
const isWallet = s => { const b = b58decode(s); return !!b && b.length === 32; };
function b58encode(bytes) {
  let n = 0n; for (const b of bytes) n = n * 256n + BigInt(b);
  let out = ''; while (n > 0n) { out = B58[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; out = '1' + out; }
  return out;
}
function b64decode(s) {
  try { const bin = atob(String(s)); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; } catch (e) { return null; }
}
function hex(buf) { return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join(''); }
async function sha256(s) { return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))); }
function randomToken(bytes = 32) { const a = new Uint8Array(bytes); crypto.getRandomValues(a); return hex(a); }
const csv = s => String(s || '').split(/[\s,]+/).map(x => x.trim()).filter(Boolean);

// the exact text the wallet signs — rebuilt on the server from the stored nonce, never trusted from the app
function signInMessage(wallet, nonce, issued) {
  // plain text on purpose: Phantom strictly checks messages written in the "Sign in with Solana" format
  return `Sign in to Scan Holders\n\nWallet: ${wallet}\nNonce: ${nonce}\nTime: ${new Date(issued * 1000).toISOString()}\n\n` +
    `This only proves you own this wallet. It costs nothing and sends no transaction.`;
}
async function verifyEd25519(pubBytes, sigBytes, msgBytes) {
  for (const alg of [{ name: 'Ed25519' }, { name: 'NODE-ED25519', namedCurve: 'NODE-ED25519' }]) {
    try {
      const key = await crypto.subtle.importKey('raw', pubBytes, alg, false, ['verify']);
      return await crypto.subtle.verify(alg.name === 'Ed25519' ? 'Ed25519' : alg, key, sigBytes, msgBytes);
    } catch (e) { /* try the older name */ }
  }
  return false;
}

// ---------- database ----------
let ready = false;
async function init(env) {
  if (ready) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, wallet TEXT UNIQUE, email TEXT UNIQUE, name TEXT,
      plan TEXT NOT NULL DEFAULT 'free', plan_until INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, last_seen INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS nonces(nonce TEXT PRIMARY KEY, wallet TEXT NOT NULL, issued INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS apikeys(name TEXT PRIMARY KEY, value TEXT NOT NULL, updated INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'untested', checked INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '')`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS site_wallets(wallet TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', handle TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'smart', source TEXT NOT NULL DEFAULT 'manual', hidden INTEGER NOT NULL DEFAULT 0, added INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, level TEXT NOT NULL, src TEXT NOT NULL, msg TEXT NOT NULL, fix TEXT NOT NULL DEFAULT '')`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS stats(day TEXT NOT NULL, k TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(day, k))`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS hits(id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, day TEXT NOT NULL, vid TEXT NOT NULL,
      path TEXT NOT NULL, ref TEXT NOT NULL, country TEXT NOT NULL, device TEXT NOT NULL, inst INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS trades(id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, wallet TEXT NOT NULL, mint TEXT NOT NULL, side TEXT NOT NULL, sol REAL NOT NULL, sig TEXT NOT NULL)`),
    env.DB.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS trades_u ON trades(sig, wallet, mint)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS trades_ts ON trades(ts)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS trades_mint ON trades(mint, ts)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS user_wallets(user_id INTEGER NOT NULL, wallet TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', handle TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'smart', added INTEGER NOT NULL, PRIMARY KEY(user_id, wallet))`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS uw_wallet ON user_wallets(wallet)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS trades_wallet ON trades(wallet, ts)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS hits_day ON hits(day)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS hits_ts ON hits(ts)`),
    // one row per payment request; status: pending → paid | review (wrong amount / seats full → refund by hand) → refunded | expired
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY, ref TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL, plan TEXT NOT NULL,
      sol REAL NOT NULL, lamports INTEGER NOT NULL, recipient TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', sig TEXT UNIQUE, payer TEXT NOT NULL DEFAULT '',
      got INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, paid_at INTEGER NOT NULL DEFAULT 0, checked INTEGER NOT NULL DEFAULT 0,
      until_before INTEGER NOT NULL DEFAULT 0, until_after INTEGER NOT NULL DEFAULT 0, inr REAL NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '')`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS pay_user ON payments(user_id, created)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS pay_status ON payments(status, created)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS token_meta(mint TEXT PRIMARY KEY, j TEXT NOT NULL, dex_t INTEGER NOT NULL DEFAULT 0, st_t INTEGER NOT NULL DEFAULT 0, ord_t INTEGER NOT NULL DEFAULT 0)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS wallet_worth(wallet TEXT PRIMARY KEY, sol REAL, t INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS api_cache(k TEXT PRIMARY KEY, j TEXT NOT NULL, t INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS dev_launch(mint TEXT PRIMARY KEY, wallet TEXT NOT NULL, ts INTEGER NOT NULL, sig TEXT NOT NULL)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS dev_launch_ts ON dev_launch(ts)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS wallet_funder(wallet TEXT PRIMARY KEY, funder TEXT NOT NULL, sol REAL, ts INTEGER, t INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS wallet_act(wallet TEXT NOT NULL, hr INTEGER NOT NULL, n INTEGER NOT NULL DEFAULT 0, tr INTEGER NOT NULL DEFAULT 0, tiny INTEGER NOT NULL DEFAULT 0, sol REAL NOT NULL DEFAULT 0, toks INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(wallet, hr))`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS wallet_act_hr ON wallet_act(hr)`)
  ]);
  // columns added after build 1
  for (const sql of ['ALTER TABLE users ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0', "ALTER TABLE users ADD COLUMN via TEXT NOT NULL DEFAULT ''", 'ALTER TABLE users ADD COLUMN follow INTEGER NOT NULL DEFAULT 1']) {
    try { await env.DB.prepare(sql).run(); } catch (e) { /* already there */ }
  }
  for (const sql of ['ALTER TABLE payments ADD COLUMN usd REAL NOT NULL DEFAULT 0', 'ALTER TABLE trades ADD COLUMN amt REAL NOT NULL DEFAULT 0', "ALTER TABLE users ADD COLUMN prefs TEXT NOT NULL DEFAULT ''",
    'ALTER TABLE trades ADD COLUMN pct REAL NOT NULL DEFAULT 0', "ALTER TABLE site_wallets ADD COLUMN bot_why TEXT NOT NULL DEFAULT ''", 'ALTER TABLE site_wallets ADD COLUMN bot_at INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE site_wallets ADD COLUMN keep INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE site_wallets ADD COLUMN bot_n INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE site_wallets ADD COLUMN bot_avg REAL NOT NULL DEFAULT 0', 'ALTER TABLE site_wallets ADD COLUMN bot_toks INTEGER NOT NULL DEFAULT 0']) {
    try { await env.DB.prepare(sql).run(); } catch (e) { /* already there */ }
  }
  // one time: wallet limits Free 5, Paid unlimited (0)
  if (!(await env.DB.prepare("SELECT v FROM settings WHERE k = 'mig_wl5'").first())) await env.DB.batch([
    env.DB.prepare("UPDATE settings SET v = '5' WHERE k = 'free_wallets'"), env.DB.prepare("UPDATE settings SET v = '0' WHERE k = 'paid_wallets'"),
    env.DB.prepare("INSERT OR IGNORE INTO settings(k, v) VALUES('mig_wl5', '1')")]);
  ready = true;
}
// ---- database usage: rows read / written, taken from D1's own reply to every query, added to today's stats ----
const D1C = globalThis.__D1C || (globalThis.__D1C = { r: 0, w: 0, t: 0 });
function d1count(res) { const m = res && res.meta; if (m) { D1C.r += +m.rows_read || 0; D1C.w += +m.rows_written || 0; } return res; }
function wrapStmt(st) {
  return { __st: st, bind: (...a) => wrapStmt(st.bind(...a)), all: async () => d1count(await st.all()), run: async () => d1count(await st.run()), raw: (...a) => st.raw(...a),
    first: async col => { const r = d1count(await st.all()); const row = (r.results || [])[0]; return row == null ? null : col ? (row[col] ?? null) : row; } };
}
function countDB(env) {
  if (!env || !env.DB || env.DB.__counted) return env;
  const db = env.DB;
  const DB = { __counted: true, prepare: sql => wrapStmt(db.prepare(sql)), exec: (...a) => db.exec(...a), dump: (...a) => db.dump && db.dump(...a),
    batch: async list => { const out = await db.batch(list.map(x => x && x.__st ? x.__st : x)); for (const r of out || []) d1count(r); return out; } };
  for (const k of ['raw']) if (db[k]) DB[k] = db[k];
  return { ...env, DB };
}
async function flushD1(env) {
  const r = D1C.r, w = D1C.w; if (!r && !w) return; D1C.r = 0; D1C.w = 0;
  const day = dayOf(); try { await env.DB.batch([['d1_read', r], ['d1_write', w]].filter(x => x[1]).map(([k, n]) => env.DB.prepare('INSERT INTO stats(day, k, n) VALUES(?, ?, ?) ON CONFLICT(day, k) DO UPDATE SET n = n + excluded.n').bind(day, k, n))); } catch (e) { D1C.r += r; D1C.w += w; }
}

// ---- memory kept inside this worker between requests (saves database reads and writes on the free plan) ----
const MEM = globalThis.__HSMEM || (globalThis.__HSMEM = { meta: new Map(), base: new Map(), set: null, setT: 0, bumps: {}, bumpT: 0 });
const caching = () => !(globalThis.__FAST_TEST || globalThis.__NO_CACHE) || !!globalThis.__CACHE_TEST;
async function memo(key, ms, fn) { const c = MEM.base.get('m:' + key); if (caching() && c && Date.now() - c.at < ms) return c.v; const v = await fn(); if (caching()) MEM.base.set('m:' + key, { at: Date.now(), v }); return v; }
async function getSettings(env) {
  if (caching() && MEM.set && Date.now() - MEM.setT < 15000) return { ...MEM.set };
  const r = await env.DB.prepare('SELECT k, v FROM settings').all();
  const s = { ...DEFAULTS };
  for (const row of r.results || []) s[row.k] = row.v;
  MEM.set = s; MEM.setT = Date.now();
  return { ...s };
}
async function setSetting(env, k, v) {
  await env.DB.prepare('INSERT INTO settings(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(k, String(v)).run();
  if (MEM.set) MEM.set[k] = String(v);
}
async function logEvent(env, level, src, msg, fix = '') {
  const L = MEM.logT = MEM.logT || new Map(), key = level + '|' + String(msg).slice(0, 120);
  if (Date.now() - (L.get(key) || 0) < 60000) return; L.set(key, Date.now()); if (L.size > 200) L.clear();
  try {
    await env.DB.prepare('INSERT INTO events(ts, level, src, msg, fix) VALUES(?, ?, ?, ?, ?)').bind(now(), level, src, String(msg).slice(0, 300), fix).run();
    if (Math.random() < 0.05) await env.DB.prepare('DELETE FROM events WHERE id < (SELECT MAX(id) - 1000 FROM events)').run();
  } catch (e) { /* logging must never break a request */ }
}
// call counters: added up in memory and saved together every 30 s (one write per counter instead of one per call)
async function bump(env, k, by = 1) {
  if (!caching()) { try { await env.DB.prepare('INSERT INTO stats(day, k, n) VALUES(?, ?, ?) ON CONFLICT(day, k) DO UPDATE SET n = n + excluded.n').bind(dayOf(), k, by).run(); } catch (e) { } return; }
  const key = dayOf() + '|' + k; MEM.bumps[key] = (MEM.bumps[key] || 0) + by;
  if (Date.now() - MEM.bumpT > 30000) await flushBumps(env);
}
async function flushBumps(env) {
  await flushD1(env);
  const all = MEM.bumps; MEM.bumps = {}; MEM.bumpT = Date.now();
  const st = Object.entries(all).map(([key, n]) => { const [day, k] = key.split('|'); return env.DB.prepare('INSERT INTO stats(day, k, n) VALUES(?, ?, ?) ON CONFLICT(day, k) DO UPDATE SET n = n + excluded.n').bind(day, k, n); });
  if (st.length) try { await env.DB.batch(st); } catch (e) { for (const [key, n] of Object.entries(all)) MEM.bumps[key] = (MEM.bumps[key] || 0) + n; }
}
function isOwner(u, s) {
  if (!u || u.blocked) return false;
  const ws = new Set([...csv(OWNER_WALLETS), ...csv(s.owner_wallets)]);
  const es = new Set(csv(s.owner_emails).map(e => e.toLowerCase()));
  return !!((u.wallet && ws.has(u.wallet)) || (u.email && es.has(String(u.email).toLowerCase())));
}
function planActive(u) { return u.plan !== 'free' && (u.plan === 'lifetime' || u.plan_until > now()); }
function publicUser(u, s) {
  if (!u) return null;
  const active = planActive(u);
  return { id: u.id, wallet: u.wallet, email: u.email, name: u.name, plan: active ? u.plan : 'free', planUntil: active ? u.plan_until : 0,
    created: u.created, isAdmin: isOwner(u, s || DEFAULTS), follow: u.follow !== 0 };
}
async function sessionFromRequest(req, env) {
  const m = (req.headers.get('authorization') || '').match(/^Bearer ([0-9a-f]{64})$/);
  if (!m) return null;
  const s = await env.DB.prepare('SELECT user_id, created, expires FROM sessions WHERE token_hash = ?').bind(await sha256(m[1])).first();
  if (!s || s.expires < now()) return null;
  const u = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(s.user_id).first();
  if (!u || u.blocked) return null;
  return { user: u, created: s.created };
}
async function newSession(env, u) {
  const t = now(), token = randomToken(32);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires < ?').bind(t),
    env.DB.prepare('INSERT INTO sessions(token_hash, user_id, created, expires) VALUES(?, ?, ?, ?)').bind(await sha256(token), u.id, t, t + SESSION_DAYS * 86400)
  ]);
  return token;
}

// ---------- HTTP ----------
function cors(req) {
  const o = req.headers.get('origin') || '';
  const self = new URL(req.url).origin;
  const allow = ORIGINS.includes(o) || o === self || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o) ? o : ORIGINS[0];
  return { 'access-control-allow-origin': allow, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'vary': 'origin' };
}
const json = (req, o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors(req) } });
const fail = (req, status, error) => json(req, { ok: false, error }, status);
async function body(req) { try { return await req.json(); } catch (e) { return {}; } }

export default {
  async fetch(req, env, ctx) {
    env = countDB(env);
    try { return await handle(req, env, ctx); }
    catch (e) {
      if (env && env.DB) await logEvent(env, 'error', 'server', 'Server error: ' + String(e && e.message || e), 'If it repeats, send this message to Claude');
      return fail(req, 500, 'Server error: ' + String(e && e.message || e));
    }
  },
  // every 5 minutes: look for payments people made and then closed the app
  async scheduled(event, env, ctx) {
    if (!env.DB) return;
    env = countDB(env);
    await init(env);
    try { await recheckPending(env, 20); } catch (e) { await logEvent(env, 'error', 'payments', 'Payment check failed: ' + String(e && e.message || e), 'It retries by itself in 5 minutes'); }
    try { await botScanStep(env, 300); } catch (e) { await logEvent(env, 'error', 'wallets', 'Bot scan step failed: ' + String(e && e.message || e).slice(0, 160), 'It continues on the next run'); }
    try { await botSweep(env); } catch (e) { await logEvent(env, 'error', 'wallets', 'Bot check failed: ' + String(e && e.message || e), 'It retries by itself'); }
    try { await cleanOld(env); } catch (e) { }
    try { const s = await getSettings(env); if (s.fl_off && s.fl_off !== dayOf() && !s.hook_id) { await setSetting(env, 'fl_off', ''); if (MEM.flD) MEM.flD.off = false; const r = await syncHook(env, '');
      await logEvent(env, r.ok ? 'info' : 'error', 'tracking', r.ok ? `New day: live tracking back on · ${r.count} wallets` : 'New day: could not turn live tracking back on — ' + (r.error || ''), r.ok ? '' : 'Tap Turn on in Site control'); } } catch (e) { }
  }
};

async function handle(req, env, ctx) {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });
  const path = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
  if (path === '/owner') return ownerPage(OWNER_PAGE, ctx);
  if (path === '/owner/lab') return ownerPage(LAB_PAGE, ctx);
  if (path === '/owner/hit.js') return new Response('', { headers: { 'content-type': 'text/javascript' } });
  if (path === '/owner/manifest.webmanifest') return new Response(JSON.stringify({ name: 'Holder Scan Owner', short_name: 'HS Owner', start_url: '/owner', scope: '/owner', display: 'standalone',
    background_color: '#000000', theme_color: '#000000', icons: [{ src: '/owner/icon.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }, { src: '/owner/icon-180.png', sizes: '180x180', type: 'image/png' }] }),
    { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'public, max-age=3600' } });
  if (path === '/owner/icon.png' || path === '/owner/icon-180.png' || path === '/owner/icon.svg')
    return new Response(Uint8Array.from(atob(path === '/owner/icon-180.png' ? ICON_180 : ICON_512), c => c.charCodeAt(0)), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } });
  if (!env.DB) return fail(req, 500, 'D1 database is not connected as DB (see server.html, step 3)');
  await init(env);
  const later = p => { if (ctx && ctx.waitUntil) ctx.waitUntil(p); else return p; };
  later(bump(env, 'req'));

  if (path === '/api/health' || path === '/') return json(req, { ok: true, app: 'holder-scan-api', v: API_V });

  // public site info (announcement, prices, limits) — for the app
  if (path === '/api/site' && req.method === 'GET') {
    const s = await getSettings(env);
    const out = {};
    for (const k of PUBLIC_KEYS) out[k] = s[k];
    out.prices = JSON.parse(s.prices);
    const sold = await env.DB.prepare("SELECT COUNT(*) n FROM users WHERE plan = 'lifetime'").first();
    out.founderLeft = Math.max(0, Number(s.founder_max) - (sold ? sold.n : 0));
    const L = await lpState(env, s); out.launchpads = Object.keys(L.on).filter(k => L.on[k] && (LP_KEY[k.toLowerCase()] || L.seen[k]));
    const DV = rulesOf(s).dev; out.dev = { tab: !!DV.tab.on, badge: !!DV.badge.on, users: !!DV.users.on };
    return json(req, { ok: true, site: out });
  }
  // sign-in options for the owner page
  if (path === '/api/auth/config' && req.method === 'GET') {
    const s = await getSettings(env);
    return json(req, { ok: true, googleClientId: s.google_client_id || '' });
  }

  // a page view (no cookies; visitor id is a hash that changes every day)
  if (path === '/api/hit' && req.method === 'POST') {
    const ua = req.headers.get('user-agent') || '';
    if (/bot|crawl|spider|preview|headless|lighthouse/i.test(ua)) return json(req, { ok: true });
    const b = await body(req), t = now(), day = dayOf(t);
    const s = await getSettings(env);
    let salt = s['salt_' + day];
    if (!salt) { salt = randomToken(16); await setSetting(env, 'salt_' + day, salt); await env.DB.prepare("DELETE FROM settings WHERE k LIKE 'salt_%' AND k < ?").bind('salt_' + dayOf(t - 2 * 86400)).run(); }
    const ip = req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || '';
    const vid = (await sha256(salt + ip + ua)).slice(0, 16);
    let ref = '';
    try { const r = new URL(String(b.r || '')); ref = r.hostname.replace(/^www\./, ''); } catch (e) { }
    if (ref && /github\.io$|workers\.dev$/.test(ref)) ref = '';
    const device = /iphone|ipad/i.test(ua) ? 'iPhone' : /android/i.test(ua) ? 'Android' : 'PC';
    const country = (req.cf && req.cf.country) || req.headers.get('cf-ipcountry') || '??';
    const p = String(b.p || '/').slice(0, 80);
    await env.DB.prepare('INSERT INTO hits(ts, day, vid, path, ref, country, device, inst) VALUES(?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(t, day, vid, p, ref.slice(0, 60), String(country).slice(0, 2), device, b.i ? 1 : 0).run();
    if (Math.random() < 0.01) await env.DB.prepare('DELETE FROM hits WHERE ts < ?').bind(t - 120 * 86400).run();
    return json(req, { ok: true });
  }

  // 1) ask for a sign-in message
  if (path === '/api/auth/nonce' && req.method === 'POST') {
    const { wallet } = await body(req);
    if (!isWallet(wallet)) return fail(req, 400, 'Not a valid Solana wallet address');
    const t = now(), nonce = randomToken(16);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM nonces WHERE issued < ?').bind(t - NONCE_TTL),
      env.DB.prepare('INSERT INTO nonces(nonce, wallet, issued) VALUES(?, ?, ?)').bind(nonce, wallet, t)
    ]);
    return json(req, { ok: true, nonce, message: signInMessage(wallet, nonce, t) });
  }

  // 2) send back the signature → session
  if (path === '/api/auth/solana' && req.method === 'POST') {
    const { wallet, nonce, signature } = await body(req);
    const pub = b58decode(wallet), sig = b64decode(signature);
    if (!pub || pub.length !== 32 || !sig || sig.length !== 64 || typeof nonce !== 'string') return fail(req, 400, 'Sign-in data is incomplete');
    const n = await env.DB.prepare('SELECT * FROM nonces WHERE nonce = ?').bind(nonce).first();
    if (!n || n.wallet !== wallet) return fail(req, 401, 'This sign-in request is unknown or was already used — try again');
    await env.DB.prepare('DELETE FROM nonces WHERE nonce = ?').bind(nonce).run();   // one use only
    if (n.issued < now() - NONCE_TTL) return fail(req, 401, 'The sign-in request expired — try again');
    const okSig = await verifyEd25519(pub, sig, new TextEncoder().encode(signInMessage(wallet, nonce, n.issued)));
    if (!okSig) return fail(req, 401, 'The signature does not match this wallet');
    const s = await getSettings(env);
    const t = now(), existed = await env.DB.prepare('SELECT * FROM users WHERE wallet = ?').bind(wallet).first();
    if (existed && existed.blocked) return fail(req, 403, 'This account is blocked');
    if (!existed && s.signups !== '1' && !isOwner({ wallet }, s)) return fail(req, 403, 'New sign-ups are paused right now');
    await env.DB.prepare(`INSERT INTO users(wallet, created, last_seen, via) VALUES(?, ?, ?, 'wallet') ON CONFLICT(wallet) DO UPDATE SET last_seen = excluded.last_seen`).bind(wallet, t, t).run();
    const u = await env.DB.prepare('SELECT * FROM users WHERE wallet = ?').bind(wallet).first();
    if (!existed) await logEvent(env, 'info', 'users', `New user ${wallet.slice(0, 4)}…${wallet.slice(-4)} (wallet)`);
    return json(req, { ok: true, token: await newSession(env, u), user: publicUser(u, s), isNew: !existed });
  }

  // 2b) Google sign-in (needs a Google client ID in Site control)
  if (path === '/api/auth/google' && req.method === 'POST') {
    const s = await getSettings(env);
    if (!s.google_client_id) return fail(req, 400, 'Google sign-in is not set up yet');
    const { credential } = await body(req);
    if (typeof credential !== 'string' || credential.length > 4000) return fail(req, 400, 'Sign-in data is incomplete');
    const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential));
    const info = r.ok ? await r.json() : null;
    if (!info || info.aud !== s.google_client_id || String(info.email_verified) !== 'true' || !info.email || Number(info.exp) < now())
      return fail(req, 401, 'Google could not confirm this sign-in — try again');
    const email = String(info.email).toLowerCase(), t = now();
    const existed = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
    if (existed && existed.blocked) return fail(req, 403, 'This account is blocked');
    if (!existed && s.signups !== '1' && !isOwner({ email }, s)) return fail(req, 403, 'New sign-ups are paused right now');
    await env.DB.prepare(`INSERT INTO users(email, name, created, last_seen, via) VALUES(?, ?, ?, ?, 'google') ON CONFLICT(email) DO UPDATE SET last_seen = excluded.last_seen`)
      .bind(email, String(info.name || '').slice(0, 60), t, t).run();
    const u = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
    if (!existed) await logEvent(env, 'info', 'users', `New user ${email.replace(/(.{3}).*@/, '$1…@')} (Google)`);
    return json(req, { ok: true, token: await newSession(env, u), user: publicUser(u, s), isNew: !existed });
  }

  // 3) who am I
  if (path === '/api/me' && req.method === 'GET') {
    const se = await sessionFromRequest(req, env);
    if (!se) return fail(req, 401, 'Not signed in');
    await env.DB.prepare('UPDATE users SET last_seen = ? WHERE id = ?').bind(now(), se.user.id).run();
    return json(req, { ok: true, user: publicUser(se.user, await getSettings(env)) });
  }

  // 4) sign out (this device)
  if (path === '/api/auth/logout' && req.method === 'POST') {
    const m = (req.headers.get('authorization') || '').match(/^Bearer ([0-9a-f]{64})$/);
    if (m) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(m[1])).run();
    return json(req, { ok: true });
  }

  // ---------- plan payments ----------
  if (path.startsWith('/api/pay/')) return payApi(req, env, path, later);

  // ---------- live tracking: Helius sends every trade of the tracked wallets here ----------
  if (path === '/hook' && req.method === 'POST') {
    const s = await getSettings(env);
    if (!s.hook_secret || req.headers.get('authorization') !== s.hook_secret) return fail(req, 401, 'Not allowed');
    const txt = await req.text();
    later(hookWork(env, s, txt, later).catch(e => logEvent(env, 'error', 'tracking', 'Saving trades failed: ' + String(e && e.message || e).slice(0, 160), 'Check Health; it keeps trying with the next trades')));
    return json(req, { ok: true });   // answer Helius at once so it never times out
  }

  // ---------- public app (Scan Holders) ----------
  if (path === '/api/feed' || path === '/api/search' || path === '/api/trades' || path === '/api/token' || path.startsWith('/api/token/') || path === '/api/holder' || path === '/api/track' || path === '/api/wallets' || path.startsWith('/api/wallets/') || path === '/api/prefs') {
    const s = await getSettings(env);
    const se = await sessionFromRequest(req, env), u = se ? se.user : null;
    const full = !!u && (planActive(u) || isOwner(u, s));
    if (s.site_live !== '1' && !(u && isOwner(u, s))) return json(req, { ok: false, down: true, error: 'Scan Holders is being updated — back soon' }, 503);
    return publicApi(req, env, path, s, u, full, later);
  }

  // ---------- owner only ----------
  if (path.startsWith('/api/owner/')) {
    const se = await sessionFromRequest(req, env);
    if (!se) return fail(req, 401, 'Not signed in');
    const s = await getSettings(env);
    if (!isOwner(se.user, s)) return fail(req, 403, "This account isn't allowed here");
    return owner(req, env, path.slice(11), s, se, later);
  }

  return fail(req, 404, 'Not found');
}

// page cache: answer instantly from memory, refresh from GitHub in the background every 30 s
const PAGE_CACHE = {};
async function fetchPage(url) {
  try { const r = await fetch(url + '?t=' + Math.floor(Date.now() / 30000)); if (r.ok) { const h = await r.text(); PAGE_CACHE[url] = { h, t: Date.now() }; return h; } } catch (e) { }
  return '';
}
async function ownerPage(url, ctx) {
  const c = PAGE_CACHE[url];
  let html = c ? c.h : '';
  if (!c) html = await fetchPage(url);
  else if (Date.now() - c.t > 30000) { const p = fetchPage(url); if (ctx && ctx.waitUntil) ctx.waitUntil(p); }
  if (!html) html = '<!doctype html><meta name=viewport content="width=device-width"><p style="font:16px sans-serif;padding:20px">Could not load the dashboard page. Check your internet and reload.</p>';
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'SAMEORIGIN', 'content-security-policy': "frame-ancestors 'self'",
    'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' } });
}

// after wallets change, refresh the webhook list (at most once every 30 seconds)
function hookLater(env, s, later) {
  TRACKED.t = 0; if (!s.hook_id) return;
  if (now() - (+s.hook_synced || 0) < 30) { later(setSetting(env, 'hook_dirty', '1')); return; }   // sent with the next update
  later(syncHook(env, '').catch(() => { }));
}

// ---------- trades ----------
const SKIP_MINTS = new Set([SOL_MINT, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);
// the same buy/sell reading the personal app uses: one memecoin in or out, paid in SOL
function parseTrade(tx, w) {
  const tt = tx.tokenTransfers || [], ins = {}, outs = {};
  for (const x of tt) { if (!x || SKIP_MINTS.has(x.mint)) continue; const a = +x.tokenAmount || 0; if (x.toUserAccount === w) ins[x.mint] = (ins[x.mint] || 0) + a; if (x.fromUserAccount === w) outs[x.mint] = (outs[x.mint] || 0) + a; }
  const im = Object.keys(ins), om = Object.keys(outs);
  const ad = (tx.accountData || []).find(a => a.account === w); let sol = (ad ? ad.nativeBalanceChange : 0) / 1e9;
  for (const x of tt) { if (!x || x.mint !== SOL_MINT) continue; if (x.toUserAccount === w) sol += +x.tokenAmount || 0; if (x.fromUserAccount === w) sol -= +x.tokenAmount || 0; }
  if (im.length === 1 && !om.length && -sol >= 0.01) return { m: im[0], side: 'buy', sol: -sol, amt: ins[im[0]] };
  if (om.length === 1 && !im.length && sol >= 0.01) return { m: om[0], side: 'sell', sol, amt: outs[om[0]] };
  return null;
}
// every wallet we follow: site wallets (not hidden) + every user's own wallets — kept in memory for a minute
let TRACKED = { t: 0, set: new Set() };
async function tracked(env) {
  if (Date.now() - TRACKED.t < 60000) return TRACKED.set;
  const s = await getSettings(env), r = await env.DB.batch([env.DB.prepare(s.bot_watch === '1' ? "SELECT wallet FROM site_wallets WHERE hidden = 0 OR (hidden = 2 AND bot_why NOT LIKE '%flood%')" : 'SELECT wallet FROM site_wallets WHERE hidden = 0'), env.DB.prepare('SELECT DISTINCT wallet FROM user_wallets')]);
  TRACKED = { t: Date.now(), set: new Set([...(r[0].results || []), ...(r[1].results || [])].map(x => x.wallet)) };
  return TRACKED.set;
}
// keep the Helius webhook's address list the same as the wallets we follow
async function syncHook(env, origin) {
  const s = await getSettings(env), key = await getKey(env, 'helius');
  if (!key) return { ok: false, error: 'Add your Helius key first (More → API keys)' };
  let secret = s.hook_secret; if (!secret) { secret = 'hs_' + randomToken(20); await setSetting(env, 'hook_secret', secret); }
  const url = origin ? origin + '/hook' : s.hook_url; if (!url) return { ok: false, error: 'Open the dashboard once to set the address' };
  if (origin) await setSetting(env, 'hook_url', url);
  TRACKED.t = 0; const set = await tracked(env), addrs = [...set].slice(0, 100000);
  if (!addrs.length) return { ok: false, error: 'Add some site wallets first' };
  // trading only = swaps, transfers, token creation and the unlabelled kind (pump.fun trades and launches come in as UNKNOWN); falls back if Helius refuses a type
  const TYPES = s.rx_types === 'any' ? [['ANY']] : [['SWAP', 'BUY', 'SELL', 'TRANSFER', 'TOKEN_MINT', 'CREATE_POOL', 'UNKNOWN'], ['SWAP', 'TRANSFER', 'TOKEN_MINT', 'CREATE_POOL', 'UNKNOWN'], ['ANY']];
  const base = 'https://api.helius.xyz/v0/webhooks', q = '?api-key=' + encodeURIComponent(key);
  let r = null, id = s.hook_id, ti = 0;
  for (let i = 0; i < 5; i++) {
    const body = JSON.stringify({ webhookURL: url, transactionTypes: TYPES[ti], accountAddresses: addrs, webhookType: 'enhanced', authHeader: secret });
    r = await fetch(id ? `${base}/${id}${q}` : base + q, { method: id ? 'PUT' : 'POST', headers: { 'content-type': 'application/json' }, body });
    await bump(env, 'call_helius');
    if (r.status === 404 && id) { id = ''; continue; }
    if (r.status === 400 && ti < TYPES.length - 1) { ti++; continue; }
    if (r.status === 429 || r.status >= 500) { await new Promise(res => setTimeout(res, 1500 * (i + 1))); continue; }
    break;
  }
  if (r && r.ok) await setSetting(env, 'hook_types', TYPES[ti].join(','));
  if (!r || !r.ok) { const msg = 'Helius webhook update failed (' + (r ? r.status : 'no answer') + ')'; await setSetting(env, 'hook_err', msg); await logEvent(env, 'error', 'tracking', msg, 'Tap Sync again in a minute; check the Helius key'); return { ok: false, error: msg }; }
  const j = await r.json().catch(() => ({}));
  if (j.webhookID) await setSetting(env, 'hook_id', j.webhookID);
  await setSetting(env, 'hook_count', addrs.length); await setSetting(env, 'hook_synced', now()); await setSetting(env, 'hook_err', ''); await setSetting(env, 'hook_dirty', '0');
  return { ok: true, count: addrs.length, id: j.webhookID || id };
}

// SOL price (CoinGecko, no key) — remembered for 5 minutes
let PX = { t: 0, usd: null };
// SOL price in USD: CoinGecko often refuses Cloudflare servers, so Jupiter and DexScreener are backups
async function solPrice() {
  if (PX.usd && Date.now() - PX.t < 300000) return PX;
  if (!PX.usd && Date.now() - (PX.tried || 0) < 30000) return PX;
  PX.tried = Date.now();
  const ok = v => typeof v === 'number' && isFinite(v) && v > 1 && v < 100000;
  const J = async u => { try { const r = await fetch(u, { headers: { accept: 'application/json' } }); return r.ok ? await r.json().catch(() => null) : null; } catch (e) { return null; } };
  const SOLM = 'So11111111111111111111111111111111111111112';
  let usd = null, j;
  j = await J('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd'); if (j && j.solana && ok(+j.solana.usd)) usd = +j.solana.usd;
  if (!usd) { j = await J('https://lite-api.jup.ag/price/v3?ids=' + SOLM); const x = j && (j[SOLM] || (j.data && j.data[SOLM])); const v = x && +(x.usdPrice ?? x.price); if (ok(v)) usd = v; }
  if (!usd) { j = await J('https://api.dexscreener.com/tokens/v1/solana/' + SOLM); if (Array.isArray(j)) { const best = j.filter(p => p && p.baseToken && p.baseToken.address === SOLM && /^(USDC|USDT)$/.test((p.quoteToken || {}).symbol || '')).sort((a, b) => ((b.liquidity || {}).usd || 0) - ((a.liquidity || {}).usd || 0))[0]; const v = best && +best.priceUsd; if (ok(v)) usd = v; } }
  if (usd) PX = { t: Date.now(), usd, tried: PX.tried };
  return PX;
}

// ---------- Hot tab: token data cache + filter engine (build 11) ----------
// Every token's market + safety data is fetched once and shared by every user:
//  • DexScreener (free, 30 tokens per call): market cap, liquidity, volume, price change, buys/sells, boosts, paid profile, socials
//  • Solana Tracker (your key, paced one call at a time): launchpad pool, safety (bundlers, snipers, top 10, dev), fees, holders, unique buyers
//  • DexScreener orders (paced): ads — only when someone uses the Ads filter
// Launchpad list: the owner turns each one on/off in the dashboard (More → Launchpads).
// A coin's launchpad is found from Solana Tracker's launchpad name, then the mint ending, then the pool type.
// Names nobody has seen before are added to the dashboard list automatically, switched off, so no launchpad is ever missed.
const LP_REG = [
  ['Pump.fun', 1, ['pumpfun', 'pump.fun', 'pump', 'pumpfun-amm', 'pumpswap', 'pump-amm', 'pump_mayhem', 'pumpmayhem', 'pump_agent', 'pump_mayhem_agent']],
  ['Bonk.fun', 1, ['letsbonk', 'letsbonk.fun', 'bonk', 'bonk.fun', 'bonkfun']], ['Bonkers', 1, ['bonkers']],
  ['Raydium LaunchLab', 1, ['raydium-launchpad', 'launchlab', 'raydium-launchlab', 'raydiumlaunchlab']], ['StonkFun', 1, ['stonk', 'stonkfun', 'stonk.fun', 'launchonsf']],
  ['Bags', 1, ['bags', 'bags.fm']], ['Moonit', 1, ['moonshot', 'moonit', 'moonshot_app', 'moonshot-app']], ['Boop', 1, ['boop', 'boop.fun']],
  ['Sugar', 1, ['sugar']], ['Memoo', 1, ['memoo']], ['Liquid', 1, ['liquid']], ['GoFundMeme', 1, ['gofundmeme']], ['Daos.fun', 1, ['daos.fun', 'daosfun', 'daos']],
  ['Rise', 1, ['rise']], ['Printr', 1, ['printr']], ['Anoncoin', 1, ['anoncoin']], ['YeetLaunch', 1, ['yeetlaunch', 'yeet']], ['Wavebreak', 1, ['wavebreak']],
  ['Cooking.City', 1, ['cooking.city', 'cookingcity']], ['TokenMill', 1, ['tokenmill', 'tokenmill-v2']], ['Time.fun', 1, ['time.fun', 'timefun']],
  ['Believe', 0, ['believe', 'believeapp']], ['Jupiter Studio', 0, ['jupiter-studio', 'jup_studio', 'jupstudio', 'jup-studio', 'jupiter studio']], ['Heaven', 0, ['heaven', 'heavenamm', 'heavendex']],
  ['Meteora DBC (other)', 0, ['meteora-curve', 'meteora-dbc', 'dbc', 'dynamic-bonding-curve']], ['Zora', 0, ['zora', 'zora solana']], ['Virtuals', 0, ['virtuals']], ['MetaDAO', 0, ['metadao']]];
const LP_KEY = {}; for (const [name, , keys] of LP_REG) { LP_KEY[name.toLowerCase()] = name; for (const k of keys) LP_KEY[k] = name; }
const normLp = x => String(x || '').trim().toLowerCase().replace(/\s+/g, ' ');
const SUFFIX_LP = [[/pump$/, 'Pump.fun'], [/bonk$/, 'Bonk.fun'], [/BAGS$/, 'Bags'], [/boop$/, 'Boop']];
// pool types that are still on a launchpad's curve (not migrated)
const CURVE_MARKETS = new Set(['pumpfun', 'raydium-launchpad', 'launchlab', 'moonshot', 'moonit', 'boop', 'meteora-curve', 'meteora-dbc', 'heaven', 'bags']);
const AMM_MARKETS = new Set(['raydium', 'raydium-cpmm', 'raydium-amm', 'raydium-clmm', 'meteora', 'meteora-damm', 'meteora-damm-v2', 'meteora-dlmm', 'orca', 'pumpswap', 'pumpfun-amm', 'pump-amm']);
const lpDefaults = () => Object.fromEntries(LP_REG.map(([n, on]) => [n, !!on]));
async function lpState(env, s) {   // { name: on } for every known + seen launchpad
  let saved = {}, seen = {}; try { saved = JSON.parse(s.lps || '{}'); } catch (e) { } try { seen = JSON.parse(s.lp_seen || '{}'); } catch (e) { }
  const st = { ...lpDefaults() }; for (const k of Object.keys(seen)) if (!(k in st)) st[k] = false;
  for (const [k, v] of Object.entries(saved)) if (k in st) st[k] = !!v;
  return { on: st, seen };
}
// the Feed rules screen: every rule the server uses before user filters; off = not used (owner decision: no hidden rules)
const RULES0 = {
  hot: { minBuySol: { on: 1, v: 0.1 }, listSize: { on: 1, v: 1500 }, mk5Buys: { on: 0, v: 15 }, mk5Vol: { on: 0, v: 3000 }, mkPace: { on: 0, v: 2 }, mkDead: { on: 0, v: 15 },
    qLiq: { on: 0, v: 5000 }, qHolders: { on: 0, v: 50 }, qBundler: { on: 0, v: 10 }, qTop10: { on: 0, v: 30 } },
  spk: { win: { on: 1, v: 15 }, buys: { on: 1, v: 3 }, minBuySol: { on: 1, v: 0.1 }, market: { on: 0 }, mBuys: { on: 0, v: 50 }, qLiq: { on: 0, v: 5000 }, qBundler: { on: 0, v: 10 } },
  dev: { tab: { on: 1 }, launches: { on: 1 }, buys: { on: 1 }, minBuySol: { on: 1, v: 0.5 }, migOnly: { on: 0 }, inHot: { on: 1 }, badge: { on: 1 }, users: { on: 1 } } };
function rulesOf(s) {
  let r = {}; try { r = JSON.parse(s.rules || '{}'); } catch (e) { }
  const out = JSON.parse(JSON.stringify(RULES0));
  for (const g of ['hot', 'spk', 'dev']) for (const k of Object.keys(out[g])) { const x = r[g] && r[g][k]; if (x && typeof x === 'object') { out[g][k].on = x.on ? 1 : 0; if ('v' in out[g][k] && isFinite(+x.v) && +x.v >= 0) out[g][k].v = +x.v; } }
  return out;
}
const R = (r, k) => r[k] && r[k].on ? r[k].v : null;   // rule value when on, else null
const sleep = ms => new Promise(r => setTimeout(r, globalThis.__FAST_TEST ? 0 : ms));   // tests skip the pauses
function classifyLinks(urls) {
  const s = { x: false, tg: false, web: false, ig: false, tt: false, dc: false, yt: false, rd: false, gh: false, fb: false };
  for (const u0 of urls) { const u = String(u0 || '').toLowerCase(); if (!u) continue;
    if (/(^|\/\/|\.)(x|twitter)\.com/.test(u)) s.x = true; else if (/(^|\/\/)t\.me\/|telegram/.test(u)) s.tg = true;
    else if (/instagram\.com/.test(u)) s.ig = true; else if (/tiktok\.com/.test(u)) s.tt = true;
    else if (/discord\.(gg|com)/.test(u)) s.dc = true; else if (/youtube\.com|youtu\.be/.test(u)) s.yt = true; else if (/reddit\.com/.test(u)) s.rd = true;
    else if (/github\.com/.test(u)) s.gh = true; else if (/facebook\.com|fb\.com/.test(u)) s.fb = true; else if (/^https?:\/\//.test(u)) s.web = true; }
  return s;
}
// real link per social (first one found), for the token sheet buttons
function pickLinks(urls) {
  const o = {};
  for (const u0 of urls) { const u = String(u0 || '').trim(); if (!/^https?:\/\/[^/]+\/?\S*/i.test(u)) continue; const l = u.toLowerCase();
    const k = /(^|\/\/|\.)(x|twitter)\.com/.test(l) ? 'x' : /(^|\/\/)t\.me\/|telegram/.test(l) ? 'tg' : /instagram\.com/.test(l) ? 'ig' : /tiktok\.com/.test(l) ? 'tt' : 'web';
    if ((k === 'x' || k === 'tg') && /^https?:\/\/(www\.)?(x\.com|twitter\.com|t\.me)\/?$/i.test(u)) continue;   // bare site, no account
    if (!o[k]) o[k] = u.slice(0, 300); }
  return o;
}
function dexMeta(p) {
  const tx = p.txns || {}, v = p.volume || {}, pc = p.priceChange || {}, info = p.info || null, links = [];
  if (info) { (info.websites || []).forEach(w => links.push(w && w.url)); (info.socials || []).forEach(x => links.push(x && (x.url || (x.type === 'twitter' ? 'https://x.com' : x.type === 'telegram' ? 'https://t.me/' : '')))); }
  const n = x => typeof x === 'number' && isFinite(x) ? x : null, txo = o => o ? { b: +o.buys || 0, s: +o.sells || 0 } : null;
  return { sym: p.baseToken && p.baseToken.symbol, name: p.baseToken && p.baseToken.name, img: info && info.imageUrl || null, mcD: n(p.marketCap) ?? n(p.fdv), liqD: p.liquidity ? n(p.liquidity.usd) : null,
    price: n(+p.priceUsd), vol: { m5: n(v.m5), h1: n(v.h1), h6: n(v.h6), h24: n(v.h24) }, pc: { m5: n(pc.m5), h1: n(pc.h1), h6: n(pc.h6), h24: n(pc.h24) },
    tx: { m5: txo(tx.m5), h1: txo(tx.h1), h6: txo(tx.h6), h24: txo(tx.h24) }, pairAt: p.pairCreatedAt ? Math.floor(p.pairCreatedAt / 1000) : null, dexId: String(p.dexId || '').toLowerCase(),
    boosts: (p.boosts && +p.boosts.active) || 0, dexPaid: !!(info && (info.imageUrl || (info.socials || []).length || (info.websites || []).length)), socD: classifyLinks(links), lnD: pickLinks(links), url: p.url || '', pair: p.pairAddress || '' };
}
function stMeta(ti) {
  const tk = ti.token || {}, pools = Array.isArray(ti.pools) ? ti.pools : [], r = ti.risk || {}, ev = ti.events || {};
  const markets = [...new Set(pools.map(p => String(p && p.market || '').toLowerCase()).filter(Boolean))];
  const main = pools.slice().sort((a, b) => ((b && b.liquidity || {}).usd || 0) - ((a && a.liquidity || {}).usd || 0))[0] || {};
  const sec = main.security || {}, ext = { ...(tk.extensions || {}), ...(tk.strictSocials || {}) };
  let ct = tk.creation && tk.creation.created_time; if (ct > 1e12) ct = Math.floor(ct / 1000);
  const pct = o => o && typeof o.totalPercentage === 'number' ? o.totalPercentage : null;
  const lpNames = [...new Set([tk.launchpad, ti.launchpad, ...pools.map(p => p && (p.launchpad || p.launchpadName || p.platform))].map(x => x && typeof x === 'object' ? (x.name || x.id || '') : x).filter(x => typeof x === 'string' && x).map(normLp))];
  return { symS: tk.symbol, nameS: tk.name, imgS: tk.image, markets, lpNames, created: ct || null, liqS: main.liquidity ? main.liquidity.usd ?? null : null, mcS: main.marketCap ? main.marketCap.usd ?? null : null,
    freeze: 'freezeAuthority' in sec ? sec.freezeAuthority : undefined, mintA: 'mintAuthority' in sec ? sec.mintAuthority : undefined, curve: typeof main.curvePercentage === 'number' ? main.curvePercentage : null,
    bundlers: pct(r.bundlers), snipers: pct(r.snipers), insS: pct(r.insiders), top10: typeof r.top10 === 'number' ? r.top10 : null, dev: r.dev && typeof r.dev.percentage === 'number' ? r.dev.percentage : null,
    fees: r.fees && typeof r.fees.total === 'number' ? r.fees.total : null, holders: typeof ti.holders === 'number' ? ti.holders : null,
    pc30e: ev['30m'] && typeof ev['30m'].priceChangePercentage === 'number' ? ev['30m'].priceChangePercentage : null,
    socS: classifyLinks(Object.values(ext).filter(x => typeof x === 'string')), lnS: pickLinks(Object.values(ext).filter(x => typeof x === 'string')) };
}
async function metaGet(env, mints, fromDb) {
  const out = {}, need = [], c = caching() && !fromDb, T = Date.now();
  for (const m of mints) { const e = c && MEM.meta.get(m); if (e && T - e.at < 600000) out[m] = e.m; else need.push(m); }
  for (let i = 0; i < need.length; i += 90) {
    const part = need.slice(i, i + 90);
    const rows = (await env.DB.prepare(`SELECT * FROM token_meta WHERE mint IN (${part.map(() => '?').join(',')})`).bind(...part).all()).results || [];
    for (const r of rows) { try { const m = { ...JSON.parse(r.j), _dt: r.dex_t, _st: r.st_t, _ot: r.ord_t }; const e = MEM.meta.get(r.mint);
      out[r.mint] = e && (e.m._dt || 0) > m._dt ? { ...m, ...e.m, _st: Math.max(m._st || 0, e.m._st || 0) } : m; if (caching()) MEM.meta.set(r.mint, { m: out[r.mint], at: T }); } catch (e) { } }
    if (caching()) for (const mm of part) if (!out[mm]) { const e = MEM.meta.get(mm); if (e) out[mm] = e.m; }
  }
  if (MEM.meta.size > 6000) { const cut = [...MEM.meta.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 2000); for (const [k] of cut) MEM.meta.delete(k); }
  return out;
}
const memMeta = (mint, m) => { if (!caching()) return; const e = MEM.meta.get(mint); MEM.meta.set(mint, { m, at: e ? e.at : Date.now() }); };
async function metaPut(env, patches, col, known) {   // patches: { mint: partial object }; known = metas the caller already has
  const ms = Object.keys(patches); if (!ms.length) return;
  const cur = known ? { ...(await metaGet(env, ms.filter(m => !known[m]), true)), ...known } : await metaGet(env, ms, true), t = now(), st = [];
  for (const m of ms) {
    const old = cur[m] || {}; const { _dt, _st, _ot, ...base } = old;
    const j = JSON.stringify({ ...base, ...patches[m] });
    st.push(env.DB.prepare(`INSERT INTO token_meta(mint, j, dex_t, st_t, ord_t) VALUES(?, ?, ?, ?, ?) ON CONFLICT(mint) DO UPDATE SET j = excluded.j,
      dex_t = MAX(token_meta.dex_t, excluded.dex_t), st_t = MAX(token_meta.st_t, excluded.st_t), ord_t = MAX(token_meta.ord_t, excluded.ord_t)`)
      .bind(m, j, col === 'dex' ? t : 0, col === 'st' ? t : 0, col === 'ord' ? t : 0));
    if (caching()) { const e = MEM.meta.get(m), base2 = e ? e.m : old; memMeta(m, { ...base2, ...patches[m], ...(col === 'dex' ? { _dt: t } : col === 'st' ? { _st: t } : { _ot: t }) }); }
  }
  for (let i = 0; i < st.length; i += 50) await env.DB.batch(st.slice(i, i + 50));
}
// DexScreener: refresh tokens older than a minute, 30 per call
async function dexRefresh(env, mints, metas, keep) {   // keep: coins worth saving to the database (wallet coins); the rest stays in memory
  const stale = mints.filter(m => !metas[m] || now() - (metas[m]._dt || 0) > 60);
  const chunks = []; for (let i = 0; i < stale.length; i += 30) chunks.push(stale.slice(i, i + 30));
  const patches = {};
  for (let i = 0; i < chunks.length; i += 4) {
    await Promise.all(chunks.slice(i, i + 4).map(async part => {
      try {
        const r = await fetch('https://api.dexscreener.com/tokens/v1/solana/' + part.join(','), { headers: { accept: 'application/json' } }); await bump(env, 'call_dex');
        const list = r.ok ? await r.json() : null; if (!Array.isArray(list)) return;
        const best = {};
        for (const p of list) { const a = p && p.baseToken && p.baseToken.address; if (!a || !part.includes(a)) continue; if (!best[a] || ((p.liquidity || {}).usd || 0) > ((best[a].liquidity || {}).usd || 0)) best[a] = p; }
        for (const m of part) patches[m] = best[m] ? dexMeta(best[m]) : { noDex: true };
      } catch (e) { }
    }));
  }
  const save = {}, T = now();
  for (const [m, p] of Object.entries(patches)) { metas[m] = { ...(metas[m] || {}), ...p, _dt: T }; memMeta(m, metas[m]);
    if (!caching() || !keep || keep.has(m)) { const e = MEM.meta.get(m); if (!caching() || !e || !e.pt || T - e.pt > 600) { save[m] = p; if (e) e.pt = T; } } }
  await metaPut(env, save, 'dex', metas);
}
// Solana Tracker: one call at a time (your plan answers 429 to bursts), shared lock so only one worker runs it
async function stWork(env, mints, wantOrders) {
  const DB = env.DB, t = now();
  await DB.prepare("INSERT OR IGNORE INTO settings(k, v) VALUES('st_lock', '0')").run();
  const got = await DB.prepare("UPDATE settings SET v = ? WHERE k = 'st_lock' AND CAST(v AS INTEGER) < ?").bind(String(t + 28), t).run();
  if (!got.meta || !got.meta.changes) return 0;
  let n = 0;
  try {
    const key = await getKey(env, 'stracker'), t0 = Date.now();
    const metas = await metaGet(env, mints);
    const get = async p => { const r = await fetch('https://data.solanatracker.io' + p, { headers: { 'x-api-key': key, accept: 'application/json' } }); await bump(env, 'call_stracker'); return { s: r.status, j: r.ok ? await r.json().catch(() => null) : null }; };
    if (key) for (const m of mints.filter(m => !metas[m] || now() - (metas[m]._st || 0) > 240)) {
      if (Date.now() - t0 > 22000) break;
      const a = await get('/tokens/' + m);
      if (a.s === 429) { await sleep(3000); continue; }
      await sleep(1050);
      const b = await get('/stats/' + m);
      const patch = a.j ? stMeta(a.j) : { noST: a.s === 404 };
      if (b.j) { const ub = {}, sv = {}, sp = {}; for (const k of ['15m', '30m', '1h', '24h']) if (b.j[k] && typeof b.j[k].buyers === 'number') ub[k] = b.j[k].buyers;
        for (const k of ['5m', '30m', '1h', '4h', '24h']) { const o = b.j[k]; if (!o) continue; const vv = typeof o.volume === 'number' ? o.volume : o.volume && typeof o.volume.total === 'number' ? o.volume.total : null;
          if (vv != null) sv[k] = vv; if (typeof o.priceChangePercentage === 'number') sp[k] = o.priceChangePercentage; }
        patch.stv = sv; patch.stp = sp;
        patch.ub = ub; if (b.j['30m'] && typeof b.j['30m'].priceChangePercentage === 'number') patch.pc30 = b.j['30m'].priceChangePercentage; }
      await metaPut(env, { [m]: patch }, 'st'); n++;
      await sleep(1050);
    }
    if (wantOrders) for (const m of mints.filter(m => !metas[m] || now() - (metas[m]._ot || 0) > 900).slice(0, 15)) {
      if (Date.now() - t0 > 24000) break;
      try { const r = await fetch('https://api.dexscreener.com/orders/v1/solana/' + m); await bump(env, 'call_dex');
        const arr = r.ok ? await r.json() : null; const L = Array.isArray(arr) ? arr : (arr && Array.isArray(arr.orders) ? arr.orders : null);
        if (L) await metaPut(env, { [m]: { ads: L.some(o => o && (o.type === 'tokenAd' || o.type === 'trendingBarAd') && o.status === 'approved'), paidO: L.some(o => o && o.type === 'tokenProfile' && o.status === 'approved') } }, 'ord');
      } catch (e) { }
      await sleep(1050);
    }
  } finally { await DB.prepare("UPDATE settings SET v = '0' WHERE k = 'st_lock'").run(); }
  return n;
}
// whole-market candidates (KOL and Smart both off): Solana Tracker's latest / graduating / graduated launchpad tokens, refreshed once a minute for everyone
async function marketMints(env, size) {
  const DB = env.DB, c = await DB.prepare("SELECT v FROM settings WHERE k = 'mkt'").first();
  let cache = null; try { cache = c ? JSON.parse(c.v) : null; } catch (e) { }
  if (cache && now() - cache.t < 60) return cache.m;
  await setSetting(env, 'mkt', JSON.stringify({ t: now(), m: cache ? cache.m : [] }));   // others use the old list while this one refreshes
  const key = await getKey(env, 'stracker'); if (!key) return cache ? cache.m : [];
  try {
    const get = async p => { const r = await fetch('https://data.solanatracker.io' + p, { headers: { 'x-api-key': key, accept: 'application/json' } }); await bump(env, 'call_stracker');
      const j = r.ok ? await r.json().catch(() => null) : null; if (!r.ok) await logEvent(env, 'error', 'hot', `Solana Tracker ${p.split('?')[0]} answered ${r.status}`, r.status === 429 ? 'Too many calls — it retries next minute' : r.status === 401 || r.status === 403 ? 'Check the Solana Tracker key / plan' : 'It retries next minute'); return j; };
    let list = [];
    const j = await get('/tokens/multi/all?limit=' + Math.max(50, Math.min(500, Math.ceil((size || 1500) / 3))));
    if (j && typeof j === 'object' && !Array.isArray(j)) list = [...(j.latest || []), ...(j.graduating || []), ...(j.graduated || [])];
    if (!list.length) { await sleep(1100); const tr = await get('/tokens/trending/5m'); if (Array.isArray(tr)) list = tr; }
    if (!list.length) { await sleep(1100); const la = await get('/tokens/latest'); if (Array.isArray(la)) list = la; }
    list = list.filter(x => x && x.token && x.token.mint);
    if (!list.length) return cache ? cache.m : [];
    const patches = {}; for (const ti of list) patches[ti.token.mint] = stMeta(ti);
    await metaPut(env, patches, 'st');
    const m = [...new Set(list.map(x => x.token.mint))];
    await setSetting(env, 'mkt', JSON.stringify({ t: now(), m }));
    return m;
  } catch (e) { return cache ? cache.m : []; }
}
// ---- reading a token's numbers (one place, so every filter reads the same value) ----
function lpOf(mint, m) {   // → { name, known }  (name null = not a launchpad coin as far as we can tell)
  for (const n of m.lpNames || []) return { name: LP_KEY[n] || n, known: !!LP_KEY[n] };
  for (const [re, name] of SUFFIX_LP) if (re.test(mint)) return { name, known: true };
  for (const mk of m.markets || []) if (LP_KEY[mk]) return { name: LP_KEY[mk], known: true };
  if (LP_KEY[m.dexId]) return { name: LP_KEY[m.dexId], known: true };
  const curve = (m.markets || []).find(x => !AMM_MARKETS.has(x));   // an unknown curve-type pool → new launchpad to show in the dashboard
  return curve ? { name: curve, known: false } : { name: null, known: false };
}
function stageOf(m) {
  const mk = m.markets || [];
  if (mk.length) return mk.some(x => AMM_MARKETS.has(x)) ? 'mig' : 'bond';
  if (m.dexId) return CURVE_MARKETS.has(m.dexId) ? 'bond' : 'mig';
  return null;
}
const winKey = w => w <= 900 ? 'm5' : w <= 3600 ? 'h1' : w <= 14400 ? 'h6' : 'h24';
const ubKey = w => w <= 900 ? '15m' : w <= 3600 ? '1h' : '24h';
function view(mint, m, win) {
  const st = stageOf(m), k = winKey(win), tx = (m.tx || {})[k], vol = (m.vol || {})[k] ?? null;
  const soc = m.socD || {}, so = m.socS || {};
  const lp = lpOf(mint, m);
  return { lp: lp.name, lpKnown: lp.known, stage: st, created: m.created || m.pairAt || null, url: m.url || null, pair: m.pair || null,
    mc: m.mcD ?? m.mcS ?? null, liq: st === 'bond' ? (m.liqS ?? m.liqD ?? null) : (m.liqD ?? m.liqS ?? null),
    vol, buys: tx ? tx.b : null, sells: tx ? tx.s : null, bs: tx && tx.s ? tx.b / tx.s : tx && tx.b ? tx.b : null,
    ub: m.ub ? m.ub[ubKey(win)] ?? null : null, fees: m.fees ?? null, holders: m.holders ?? null,
    bundlers: m.bundlers ?? null, snipers: m.snipers ?? null, top10: m.top10 ?? null, dev: m.dev ?? null,
    pc: { '5m': (m.pc || {}).m5 ?? null, '30m': m.pc30 ?? m.pc30e ?? null, '6h': (m.pc || {}).h6 ?? null, '24h': (m.pc || {}).h24 ?? null, h1: (m.pc || {}).h1 ?? null },
    soc: Object.fromEntries(['x', 'tg', 'web', 'ig', 'tt', 'dc', 'yt', 'rd', 'gh', 'fb'].map(k => [k, !!(soc[k] || so[k])])), insiders: m.insS ?? null, markets: Array.isArray(m.markets) ? m.markets : [],
    paid: m.dexPaid || m.paidO || false, boosted: (m.boosts || 0) > 0, ads: typeof m.ads === 'boolean' ? m.ads : null,
    unsafe: (m.freeze !== undefined && m.freeze !== null && m.freeze !== '') || (m.mintA !== undefined && m.mintA !== null && m.mintA !== ''),
    curve: typeof m.curve === 'number' ? m.curve : null, hasST: !!m._st, sym: m.sym || m.symS || '', name: m.name || m.nameS || '', img: m.img || m.imgS || null, price: m.price ?? null };
}
// ---- filters: read and clean what the app sends; free accounts keep only the free filters ----
const num = (x, lo, hi) => { const n = Number(x); return isFinite(n) && n >= lo && n <= hi ? n : null; };
function range(o, hi) { if (!o || typeof o !== 'object') return null; const a = num(o.min, 0, hi), b = num(o.max, 0, hi); return a == null && b == null ? null : { min: a, max: b }; }
function parseFilters(raw, full) {
  let f = {}; try { f = JSON.parse(raw || '{}') || {}; } catch (e) { }
  const b = f.b || {}, out = { b: { all: b.all !== false, kol: b.kol !== false, smart: b.smart !== false } };
  if (out.b.all && out.b.kol !== out.b.smart) out.b.all = false;   // old All + one type → that type only
  if (!out.b.kol && !out.b.smart) out.b.all = true;
  out.stage = { bond: !f.stage || f.stage.bond !== false, mig: !f.stage || f.stage.mig !== false }; if (!out.stage.bond && !out.stage.mig) out.stage = { bond: true, mig: true };
  out.lpOff = Array.isArray(f.lpOff) ? f.lpOff.filter(x => typeof x === 'string' && x.length <= 60).slice(0, 80) : [];
  out.age = range(f.age, 1e9); out.mc = range(f.mc, 1e13); out.liq = range(f.liq, 1e12);
  out.minb = 0;   // Minimum buyers filter removed (owner decision 28 Nov 2026)
  if (!full) { out.sort = 'hot'; return out; }
  out.minsol = num(f.minsol, 0, 1e7) || 0; out.hold = num(f.hold, 0, 100) || 0; out.lastb = num(f.lastb, 0, 86400 * 7) || 0;
  if (f.pc && (f.pc.dir === 'up' || f.pc.dir === 'down')) out.pc = { dir: f.pc.dir, min: num(f.pc.min, 0, 1e6) || 0, tf: ['5m', '30m', '6h', '24h'].includes(f.pc.tf) ? f.pc.tf : '5m' };
  for (const k of ['bun', 'snp', 'top', 'dev']) out[k] = range(f[k], 100);
  out.vol = range(f.vol, 1e13); out.fee = range(f.fee, 1e9); out.ubr = range(f.ubr, 1e9); out.bsr = range(f.bsr, 1e6); out.hld = range(f.hld, 1e9); out.btx = range(f.btx, 1e9); out.stx = range(f.stx, 1e9);
  out.soc = Array.isArray(f.soc) ? f.soc.filter(x => ['x', 'web', 'ig', 'tt', 'tg'].includes(x)) : [];
  out.paid = !!f.paid; out.boost = !!f.boost; out.ads = !!f.ads;
  out.sort = ['hot', 'new', 'buyers', 'sol', 'mc', 'vol', 'fees'].includes(f.sort) ? f.sort : 'hot';
  return out;
}
// 15 buys in 5 min ≈ 30, 200 ≈ 60, 1,000+ with a strong spike ≈ 90+
const mktScore = (b5, ratio) => Math.max(1, Math.min(99, Math.round(25 * Math.log10(1 + (b5 || 0)) + 6 * Math.min(5, ratio || 0))));
const inR = (v, r) => !r || (v != null && (r.min == null || v >= r.min) && (r.max == null || v <= r.max));   // filter on + no data → hidden
// KOL / smart (and the user's own) wallet buys per token + wallet. Site wallets are shared by everyone, so that part is
// worked out once every 45 s and kept in memory; only the time window is scanned, then 48 h of history for the coins found.
const AGG = (sel, extra) => `SELECT t.mint, t.wallet, ${sel} SUM(t.sol) bsol, MAX(t.sol) bmax, COUNT(*) bn, MIN(t.ts) bfirst FROM trades t ${extra}`;
async function pairHist(env, mints, since, minBuy, wallets) {
  const out = {};
  for (let i = 0; i < mints.length; i += 80) {
    const part = mints.slice(i, i + 80), wq = wallets ? ` AND wallet IN (${wallets.map(() => '?').join(',')})` : '';
    const rs = (await env.DB.prepare(`SELECT mint, wallet, MAX(CASE WHEN side = 'buy' AND sol >= ? THEN ts END) blast, SUM(CASE WHEN side = 'buy' THEN amt ELSE 0 END) bamt,
      SUM(CASE WHEN side = 'buy' AND amt > 0 THEN sol ELSE 0 END) bsolA, SUM(CASE WHEN side = 'sell' THEN amt ELSE 0 END) samt, SUM(CASE WHEN side = 'sell' THEN 1 ELSE 0 END) sn, SUM(CASE WHEN side = 'sell' THEN sol ELSE 0 END) ssol, SUM(CASE WHEN side = 'buy' THEN sol ELSE 0 END) b48
      FROM trades WHERE mint IN (${part.map(() => '?').join(',')}) AND ts > ?${wq} GROUP BY mint, wallet`).bind(minBuy, ...part, since, ...(wallets || [])).all()).results || [];
    for (const r of rs) out[r.mint + '|' + r.wallet] = r;
  }
  return out;
}
async function trackedRows(env, t, win, minBuy, uid, follow) {
  const DB = env.DB, since = t - 48 * 3600;
  let site = [];
  if (follow) {
    const k = win + '|' + minBuy, c = MEM.base.get(k);
    if (caching() && c && Date.now() - c.at < 45000) site = c.rows;
    else {
      const rs = (await DB.prepare(AGG('sw.kind, sw.name, sw.handle,', `JOIN site_wallets sw ON sw.wallet = t.wallet AND sw.hidden = 0 WHERE t.ts > ? AND t.side = 'buy' AND t.sol >= ? GROUP BY t.mint, t.wallet LIMIT 6000`)).bind(t - win, minBuy).all()).results || [];
      const h = await pairHist(env, [...new Set(rs.map(r => r.mint))], since, minBuy);
      site = rs.map(r => ({ ...(h[r.mint + '|' + r.wallet] || {}), ...r, uname: null }));
      if (caching()) MEM.base.set(k, { at: Date.now(), rows: site });
    }
  }
  if (uid < 0) return site;
  const mine = (await DB.prepare('SELECT wallet, kind, name FROM user_wallets WHERE user_id = ?').bind(uid).all()).results || [];
  if (!mine.length) return site;
  const siteSet = new Set(site.map(r => r.wallet)), ws = mine.map(x => x.wallet), info = Object.fromEntries(mine.map(x => [x.wallet, x]));
  const own = [];
  for (let i = 0; i < ws.length; i += 80) {
    const part = ws.slice(i, i + 80);
    own.push(...((await DB.prepare(AGG('', `WHERE t.wallet IN (${part.map(() => '?').join(',')}) AND t.ts > ? AND t.side = 'buy' AND t.sol >= ? GROUP BY t.mint, t.wallet`)).bind(...part, t - win, minBuy).all()).results || []));
  }
  const h = await pairHist(env, [...new Set(own.map(r => r.mint))], since, minBuy, ws);
  const ownRows = own.filter(r => !siteSet.has(r.wallet) || !follow).map(r => ({ ...(h[r.mint + '|' + r.wallet] || {}), ...r, kind: info[r.wallet].kind || 'smart', name: null, handle: '', uname: info[r.wallet].name || '' }));
  return follow ? site.concat(ownRows) : ownRows;
}
async function hotFeed(req, env, s, u, full, later, q, spikes) {
  const DB = env.DB, t = now(), uid = u ? u.id : -1, follow = !u || u.follow !== 0;
  // New tab: newest market coins, only Market cap + Volume (1h) filters for everyone; safety + launchpad switches still apply, Hot's quality rules don't
  const isNew = !spikes && q.get('tab') === 'new';
  const RU = rulesOf(s), rh = spikes ? RU.spk : isNew ? {} : RU.hot, LPS = await lpState(env, s);
  const win = spikes ? Math.max(60, (R(RU.spk, 'win') || 15) * 60) : isNew ? 3600 : [300, 900, 3600, 14400, 86400].includes(+q.get('win')) ? +q.get('win') : 3600;
  // KOL / Smart / Mine tabs: only that kind of wallet, site rules only (your Hot filters are not used here)
  const only = !spikes && ['kol', 'smart', 'mine', 'dev'].includes(q.get('tab')) ? q.get('tab') : null, DV = RU.dev;
  const W = !isNew && q.get('fs') != null ? (() => { let r = {}; try { r = JSON.parse(q.get('fs')) || {}; } catch (e) { }
    const st = ['bond', 'mig'].includes(r.stage) ? r.stage : 'both', b = wParse(r.b, full), m = wParse(r.m, full); m.curve = null; m.sort = b.sort;
    return { stage: st, b, m, vis: st === 'both' ? [b, m] : st === 'bond' ? [b] : [m] }; })() : null;
  let f = spikes || only ? parseFilters(JSON.stringify({ b: { all: false, kol: only !== 'smart', smart: only !== 'kol' } }), full)
    : isNew ? (() => { let r = {}; try { r = JSON.parse(q.get('f') || '{}') || {}; } catch (e) { } const o = parseFilters('{}', true); o.mc = range(r.mc, 1e13); o.vol = range(r.vol, 1e13); o.sort = 'new'; return o; })()
    : parseFilters(q.get('f'), full);
  const wAds = W ? W.vis.some(z => z.ads) : false;
  if (W && !spikes && !only) { const v = W.vis, has = k => v.some(z => z.wb === 'all' || z.wb === 'both' || z.wb === k);
    f = { ...parseFilters('{}', full), b: { all: v.some(z => z.wb === 'all'), kol: has('kol'), smart: has('smart') } }; }
  if (W) { f.sort = W.b.sort; f.ads = false; }   // per-side checks below; DEX ads still fetched when a side wants them
  // Buyers: All = whole market + every KOL and smart wallet coin, ranked equally. Otherwise KOL / Smart / both.
  const ALL = !spikes && !isNew && f.b.all, tOnly = !isNew && (f.b.kol || f.b.smart);
  const tracked = ALL || tOnly, FREE = Math.max(1, +s.free_tokens || 4);
  const minBuy = only === 'dev' ? R(DV, 'minBuySol') || 0 : R(rh, 'minBuySol') || 0;
  const devIn = !spikes && !only && DV.inHot.on && (ALL || (f.b.kol && f.b.smart));   // Hot: tracked devs count like KOL / smart (owner switch)
  const kinds = only === 'dev' ? (DV.buys.on ? ['dev'] : []) : ALL ? ['kol', 'smart', ...(devIn ? ['dev'] : [])] : [f.b.kol ? 'kol' : null, f.b.smart ? 'smart' : null, devIn ? 'dev' : null].filter(Boolean);
  let toks = [];
  if (tracked) {
    // one row per token + wallet: buys in the window (0.1 SOL or more), token amounts for "still holding", last buy
    const rows = await trackedRows(env, t, win, minBuy, uid, follow);
    const by = {};
    for (const r of rows) {
      if (only === 'mine' ? r.uname == null : !kinds.includes(r.kind)) continue;
      const holding = r.bamt > 0 ? (r.bamt - r.samt) / r.bamt > 0.5 : r.sn === 0;
      const age = t - r.blast, fresh = age < 900 ? 1 : age < 3600 ? 0.7 : age < 14400 ? 0.4 : 0.2;
      const x = by[r.mint] = by[r.mint] || { mint: r.mint, nb: 0, kol: 0, smart: 0, dev: 0, buyers: 0, solIn: 0, holding: 0, first: Infinity, last: 0, raw: 0, sold: 0, w: [], entrySol: 0, entryAmt: 0, firstPx: null, firstTs: Infinity };
      x[r.kind] = (x[r.kind] || 0) + 1; x.buyers++; x.nb += r.bn; x.solIn += r.bsol; if (holding) x.holding++; else x.sold++;
      x.big = Math.max(x.big || 0, r.bmax || 0); x.net = (x.net || 0) + (r.b48 || 0) - (r.ssol || 0);
      x.first = Math.min(x.first, r.bfirst); x.last = Math.max(x.last, r.blast);
      x.raw += (r.kind === 'kol' ? 3 : 2) * fresh * (holding ? 1 : 0.3);
      if (r.bamt > 0 && r.bsolA > 0) { x.entrySol += r.bsolA; x.entryAmt += r.bamt; if (r.bfirst < x.firstTs) { x.firstTs = r.bfirst; x.firstPx = r.bsolA / r.bamt; } }
      x.w.push({ w: r.wallet, kind: r.uname != null && only === 'mine' ? 'mine' : r.kind, name: r.name || r.uname || '', x: r.handle || '', sol: Math.round(r.bsol * 100) / 100, ts: r.bfirst, lt: r.blast, holding });
    }
    // Dev tab: tokens a tracked dev wallet created in this window
    if (only === 'dev' && DV.launches.on) {
      const L = (await DB.prepare(`SELECT l.mint, l.wallet, l.ts, sw.name, sw.handle, uw.name uname FROM dev_launch l LEFT JOIN site_wallets sw ON sw.wallet = l.wallet AND sw.kind = 'dev' AND sw.hidden = 0
        LEFT JOIN user_wallets uw ON uw.wallet = l.wallet AND uw.user_id = ? AND uw.kind = 'dev' WHERE l.ts > ? AND (${follow ? 'sw.wallet IS NOT NULL OR ' : ''}uw.wallet IS NOT NULL) ORDER BY l.ts DESC LIMIT 200`).bind(uid, t - win).all()).results || [];
      for (const l of L) { const x = by[l.mint] = by[l.mint] || { mint: l.mint, nb: 0, kol: 0, smart: 0, dev: 0, buyers: 0, solIn: 0, holding: 0, first: l.ts, last: l.ts, raw: 0, sold: 0, w: [], entrySol: 0, entryAmt: 0, firstPx: null, firstTs: Infinity };
        x.launch = { w: l.wallet, ts: l.ts }; x.last = Math.max(x.last, l.ts); x.raw += 3;
        if (!x.w.some(z => z.w === l.wallet)) { x.w.push({ w: l.wallet, kind: 'dev', name: l.name || l.uname || '', x: l.handle || '', sol: 0, ts: l.ts, lt: l.ts, holding: true, act: 'launch' }); x.buyers++; x.dev++; }
        else for (const z of x.w) if (z.w === l.wallet) z.act = 'launch'; }
    }
    toks = Object.values(by).map(x => { x.raw += Math.log2(1 + x.solIn) * 0.5; return x; });
    // dev records (tokens made / migrated) from the Dev tab cache, for "only devs with a migrated token" and the migrate-rate sort
    let devStat = {};
    if (only === 'dev' && toks.length) { const ds = [...new Set(toks.flatMap(x => x.w.filter(z => z.kind === 'dev').map(z => z.w)))].slice(0, 300);
      for (let i = 0; i < ds.length; i += 90) { const part = ds.slice(i, i + 90);
        for (const r of (await DB.prepare(`SELECT k, j FROM api_cache WHERE k IN (${part.map(() => '?').join(',')})`).bind(...part.map(w => 'dv:' + w)).all()).results || []) { try { const j = JSON.parse(r.j); devStat[r.k.slice(3)] = { n: j.total, mig: j.migrated }; } catch (e) { } } }
      for (const x of toks) { const st = x.w.filter(z => z.kind === 'dev').map(z => devStat[z.w]).filter(Boolean); x.devN = st.length ? Math.max(...st.map(z => z.n || 0)) : null; x.devMig = st.length ? Math.max(...st.map(z => z.mig || 0)) : null; }
      if (DV.migOnly.on) toks = toks.filter(x => x.devMig > 0); }
    if (spikes) toks = toks.filter(x => x.nb >= (R(RU.spk, 'buys') || 1));
    toks = toks.sort((a, b) => b.raw - a.raw).slice(0, 150);
    if (ALL) { const have = new Set(toks.map(x => x.mint)); for (const mint of await marketMints(env, R(rh, 'listSize') || 1500)) if (!have.has(mint)) toks.push({ mint, market: true }); }
    if (spikes && RU.spk.market.on) { const have = new Set(toks.map(x => x.mint)); for (const mint of await marketMints(env, R(RU.hot, 'listSize') || 1500)) if (!have.has(mint)) toks.push({ mint, market: true, spikeMkt: true }); }
  } else {
    toks = (await marketMints(env, R(rh, 'listSize') || 1500)).map(mint => ({ mint, market: true }));
  }
  const mints = toks.map(x => x.mint), metas = await metaGet(env, mints);
  await dexRefresh(env, mints, metas, new Set(toks.filter(x => !x.market).map(x => x.mint)));
  const needST = mints.filter(m => !metas[m] || now() - (metas[m]._st || 0) > 240).slice(0, 40);
  if (needST.length || f.ads || wAds) later(stWork(env, tracked && !ALL ? mints.slice(0, 60) : needST, f.ads || wAds).catch(() => 0));
  const px = await solPrice();
  let waiting = 0;
  const pass = [], D = { checked: toks.length, noLp: 0, lpOff: 0, unsafe: 0, rules: 0, filters: 0 }, newLp = {}, HID = {}, MISS = {}, ONLY = {};
  for (const x of toks) {
    const m = metas[x.mint] || {}, v = view(x.mint, m, win);
    if (!v.lp) { if (!v.hasST) waiting++; D.noLp++; continue; }                     // safety (always on): launchpad coins only
    if (!v.lpKnown && !(v.lp in LPS.on)) newLp[v.lp] = x.mint;                        // new launchpad name → dashboard list (off)
    if (!LPS.on[v.lp]) { D.lpOff++; continue; }                                       // owner switched this launchpad off
    if (v.unsafe) { D.unsafe++; continue; }                                            // safety (always on): mint or freeze authority still set
    // user filters: every one is checked so the app can say which filter hides the most (and what value would bring coins back)
    const fails = [], vals = {}, chk = (k, val) => { if (!f[k]) return; vals[k] = val; if (!inR(val, f[k])) fails.push(val == null ? k + '?' : k); };
    if (v.stage ? !f.stage[v.stage === 'bond' ? 'bond' : 'mig'] : !(f.stage.bond && f.stage.mig)) fails.push('stage');
    if (f.lpOff.includes(v.lp)) fails.push('lpOff');
    const ageS = v.created ? t - v.created : null;
    chk('age', ageS); chk('mc', v.mc); chk('liq', v.liq);
    let hot, buyersN, sol;
    // owner's Feed rules (only the ones switched on)
    const q1 = R(rh, 'qLiq'), q2 = R(rh, 'qHolders'), q3 = R(rh, 'qBundler'), q4 = R(rh, 'qTop10');
    if ((q1 != null && !(v.liq >= q1)) || (q2 != null && !(v.holders >= q2)) || (q3 != null && !(v.bundlers != null && v.bundlers <= q3)) || (q4 != null && !(v.top10 != null && v.top10 <= q4))) { D.rules++; continue; }
    if (x.market) {
      const t5 = (m.tx || {}).m5, t1 = (m.tx || {}).h1, v5 = (m.vol || {}).m5;
      const ratio = t5 && t1 && t1.b ? t5.b / Math.max(1, t1.b / 12) : t5 && t5.b ? 5 : 0;
      if (x.spikeMkt) { const tx = (m.tx || {})[winKey(win)]; if (!(tx && tx.b >= (R(RU.spk, 'mBuys') || 0))) { D.rules++; continue; } }
      else {
        const a = R(rh, 'mk5Buys'), b2 = R(rh, 'mk5Vol'), c = R(rh, 'mkPace'), d = R(rh, 'mkDead');
        if ((a != null && !(t5 && t5.b >= a)) || (b2 != null && !(v5 >= b2)) || (c != null && !(ratio >= c))) { D.rules++; continue; }
        if (d != null) { const k = d <= 5 ? 'm5' : d <= 60 ? 'h1' : d <= 360 ? 'h6' : 'h24'; const tx = (m.tx || {})[k]; if (!(tx && tx.b > 0)) { D.rules++; continue; } }
      }
      buyersN = v.buys; sol = null;
      hot = t5 ? mktScore(t5.b, ratio) : 1;
      x.spike = ratio ? Math.round(ratio * 10) / 10 : null;
    } else {
      buyersN = x.buyers; sol = x.solIn;
      const own = Math.min(99, Math.round(x.raw * 8));
      // All: same scale for every coin — a wallet coin gets the better of its wallet score and its market score, never a bonus
      if (ALL) { const t5 = (m.tx || {}).m5, t1 = (m.tx || {}).h1; const r = t5 && t1 && t1.b ? t5.b / Math.max(1, t1.b / 12) : 0; hot = Math.max(own, t5 ? mktScore(t5.b, r) : 0); x.spike = r ? Math.round(r * 10) / 10 : null; }
      else hot = own;
    }
    if (f.minb && !(buyersN != null && buyersN >= f.minb)) fails.push('minb');
    if (tOnly && x.market && (f.minsol || f.hold)) fails.push(f.minsol ? 'minsol?' : 'hold?');   // wallet-only filters on: market coins have no wallet data → hidden
    if (!x.market) {
      if (tOnly && f.minsol && !(sol >= f.minsol)) fails.push('minsol');
      if (tOnly && f.hold && !(x.buyers && 100 * x.holding / x.buyers >= f.hold)) fails.push('hold');
      if (f.lastb && !(t - x.last <= f.lastb)) fails.push('lastb');
    } else if (f.lastb) { const k = f.lastb <= 300 ? 'm5' : f.lastb <= 3600 ? 'h1' : f.lastb <= 21600 ? 'h6' : 'h24'; const tx = (m.tx || {})[k]; if (!(tx && tx.b > 0)) fails.push('lastb'); }
    if (f.pc) { const pv = v.pc[f.pc.tf]; if (pv == null) fails.push('pc?'); else if (f.pc.dir === 'up' ? !(pv > 0 && pv >= f.pc.min) : !(pv < 0 && -pv >= f.pc.min)) fails.push('pc'); }
    chk('bun', v.bundlers); chk('snp', v.snipers); chk('top', v.top10); chk('dev', v.dev);
    chk('btx', v.buys); chk('stx', v.sells); chk('vol', v.vol); chk('fee', v.fees); chk('ubr', v.ub); chk('bsr', v.bs); chk('hld', v.holders);
    if (f.soc && f.soc.length && !f.soc.every(k => v.soc[k])) fails.push('soc');
    if (f.paid && !v.paid) fails.push('paid');
    if (f.boost && !v.boosted) fails.push('boost');
    if (f.ads && v.ads !== true) { if (v.ads === null) waiting++; fails.push(v.ads === null ? 'ads?' : 'ads'); }
    if (W) { const mig = v.stage === 'mig';
      if (mig ? W.stage === 'bond' : W.stage === 'mig') { D.filters++; continue; }   // that side's chip is off
      const fx = mig ? W.m : W.b; wFails(fx, v, x, m, t, !!(only || spikes), fails, vals); if (fx.ads && v.ads === null) waiting++; }
    if (fails.length) { D.filters++;
      for (const k0 of fails) { const k = k0.replace('?', ''); HID[k] = (HID[k] || 0) + 1; if (k0.endsWith('?')) MISS[k] = (MISS[k] || 0) + 1; }
      if (fails.length === 1 && !fails[0].endsWith('?') && fails[0] in vals) (ONLY[fails[0]] = ONLY[fails[0]] || []).push(vals[fails[0]]);
      continue; }
    const supply = v.price && v.mc ? v.mc / v.price : null;
    const entry = !x.market && supply && px.usd && x.firstPx ? Math.round(x.firstPx * px.usd * supply) : null;
    pass.push({ mint: x.mint, sym: v.sym, name: v.name, img: v.img, url: v.url, pair: v.pair, mc: v.mc, liq: v.liq, ch1: v.pc.h1, pc: v.pc, hot, market: !!x.market,
      kol: x.kol || 0, smart: x.smart || 0, buyers: buyersN, solIn: sol != null ? Math.round(sol * 100) / 100 : null, first: x.first === Infinity ? null : x.first, last: x.last || null,
      holding: full && !x.market ? x.holding : undefined, sold: full && !x.market ? x.sold : undefined,
      buys: v.buys, sells: v.sells, vol: v.vol, spike: x.spike || null, stage: v.stage, lp: v.lp, created: v.created, fees: v.fees, holders: v.holders, curve: v.stage === 'bond' ? v.curve : null, soc: v.soc, dev: v.dev,
      wn: x.buyers || 0, wl: (x.w || []).slice().sort((a, b) => a.ts - b.ts).slice(0, 6).map(z => ({ kind: z.kind, name: z.name, x: z.x })),
      bundlers: v.bundlers, snipers: v.snipers, top10: v.top10, entryMc: entry, big: x.market ? null : Math.round((x.big || 0) * 100) / 100, net: x.market ? null : Math.round((x.net || 0) * 100) / 100,
      lm: x.market || !(x.w || []).length ? null : (z => ({ name: z.name, x: z.x, kind: z.kind, sol: z.sol, ts: z.lt || z.ts, act: z.act || 'buy' }))((x.w || []).slice().sort((a, b) => (b.lt || b.ts) - (a.lt || a.ts))[0]),
      dev: x.dev || 0, launch: x.launch || null, devN: x.devN ?? null, devMig: x.devMig ?? null, buyersList: (x.w || []).sort((a, b) => a.ts - b.ts).slice(0, full ? 12 : 3) });
  }
  const ks = W ? null : only && ['latest', 'buyers', 'sol', 'mc', 'mig'].includes(q.get('ks')) ? q.get('ks') : only ? 'latest' : null;
  const key = ks ? { latest: z => z.last || 0, buyers: z => z.buyers || 0, sol: z => z.solIn || 0, mc: z => z.mc || 0, mig: z => z.devN ? (z.devMig || 0) / z.devN : -1 }[ks]
    : { hot: z => z.hot, new: z => z.created || 0, buyers: z => z.buyers || 0, sol: z => z.solIn ?? z.vol ?? 0, mc: z => z.mc || 0, vol: z => z.vol || 0, fees: z => z.fees || 0,
      hld: z => z.holders || 0, last: z => z.last || 0, pc: z => z.pc && z.pc.h1 != null ? z.pc.h1 : -1e9 }[f.sort] || (z => z.hot);
  pass.sort((a, b) => key(b) - key(a) || (b.last || 0) - (a.last || 0));
  const hid = D.filters ? hidSummary(W ? W.vis[0] : f, HID, MISS, ONLY, pass.length) : null;
  if (Object.keys(newLp).length) later((async () => { const s2 = await getSettings(env); let seen = {}; try { seen = JSON.parse(s2.lp_seen || '{}'); } catch (e) { }
    let added = 0; for (const [k, mint] of Object.entries(newLp)) if (!seen[k]) { seen[k] = { first: now(), example: mint }; added++; await logEvent(env, 'info', 'launchpads', `New launchpad seen: ${k} (token ${short4(mint)})`, 'More → Launchpads → switch it on if you want it'); }
    if (added) await setSetting(env, 'lp_seen', JSON.stringify(seen)); })().catch(() => { }));
  const count = pass.length, vis = full ? pass.slice(0, 60) : pass.slice(0, FREE);
  const plan = u ? (isOwner(u, s) ? 'owner' : planActive(u) ? u.plan : 'free') : 'guest';
  const devNew = DV.tab.on && follow ? ((await DB.prepare("SELECT COUNT(*) n FROM dev_launch l JOIN site_wallets sw ON sw.wallet = l.wallet AND sw.kind = 'dev' AND sw.hidden = 0 WHERE l.ts > ?").bind(t - 3600).first()) || {}).n || 0 : 0;
  return json(req, { ok: true, devNew, tab: spikes ? 'spikes' : isNew ? 'new' : only || 'hot', ks, spk: spikes ? { min: Math.round(win / 60), buys: R(RU.spk, 'buys') || 1, market: !!RU.spk.market.on } : undefined, win, plan, mode: ALL ? 'all' : 'tracked', limit: full ? null : FREE, count, tokens: q.get('dry') ? [] : vis, locked: count - vis.length, waiting, filters: f, diag: D, hid, sets: !!W, markets: W ? [...new Set(mints.flatMap(mm => (metas[mm] || {}).markets || []))].slice(0, 40) : undefined });
}
// ---------- New tab: Solana Tracker /search (whole market, newest → oldest, up to 10 days) + checks it can't do itself ----------
const NF_FREE = new Set(['age', 'mc', 'vol', 'liq', 'stage', 'lpOff']);
const NF_RANGE = { age: 864000, mc: 1e13, liq: 1e12, hld: 1e9, fee: 1e9, curve: 100, top: 100, dev: 100, snp: 100, bun: 100, ins: 100, chat: 1e9 };
const NF_SOC = { x: 'twitter', web: 'website', tg: 'telegram', ig: 'instagram', tt: 'tiktok', dc: 'discord', yt: 'youtube', rd: 'reddit', gh: 'github', fb: 'facebook' };
const NF_TF = ['5m', '30m', '1h', '6h', '24h'], NF_PCTF = ['5m', '30m', '6h', '24h'], NF_QUOTES = ['SOL', 'USDC', 'USDT', 'USD1', 'CASH', 'CBBTC', 'LBTC'];
const NF_SORT = { new: 'createdAt', vol: 'volume', mc: 'marketCapUsd', fees: 'fees.totalTrading', hld: 'holders', curve: 'curvePercentage', chat: 'communityMessages' };
const nfRange = (o, hi) => { if (!o || typeof o !== 'object') return null; const c = x => x === '' || x == null || !isFinite(+x) ? null : Math.max(0, Math.min(hi, +x)); const a = c(o.min), b = c(o.max); return a == null && b == null ? null : { min: a, max: b }; };   // too big = the limit, never "off"
function nfParse(raw, full) {
  let r = {}; try { r = JSON.parse(raw || '{}') || {}; } catch (e) { }
  const ok = k => full || NF_FREE.has(k), f = { sort: full && NF_SORT[r.sort] ? r.sort : 'new', stage: ['bond', 'mig'].includes(r.stage) ? r.stage : 'both' };
  if (r.age && typeof r.age === 'object') r.age = { min: r.age.min != null ? Math.min(864000, +r.age.min) : null, max: r.age.max != null ? Math.min(864000, +r.age.max) : null };   // longest allowed: 10 days
  for (const [k, hi] of Object.entries(NF_RANGE)) if (ok(k)) f[k] = nfRange(r[k], hi);
  if (!f.age) f.age = { min: null, max: 4 * 86400 }; if (f.age.max == null || f.age.max > 864000) f.age.max = f.age.max == null ? 4 * 86400 : 864000;
  if (f.stage === 'mig') f.curve = null;   // bonding curve only means something for coins still bonding
  const vr = nfRange(r.vol, 1e13); f.vol = vr ? { ...vr, tf: NF_TF.includes(r.vol.tf) ? r.vol.tf : '1h' } : null;
  f.lpOff = Array.isArray(r.lpOff) ? r.lpOff.filter(x => typeof x === 'string').slice(0, 80) : [];
  if (full) {
    f.mkt = Array.isArray(r.mkt) ? r.mkt.filter(x => typeof x === 'string' && /^[\w.-]{1,40}$/.test(x)).slice(0, 30) : [];
    f.quote = Array.isArray(r.quote) ? r.quote.filter(x => NF_QUOTES.includes(x)) : [];
    f.soc = Array.isArray(r.soc) ? r.soc.filter(x => x in NF_SOC) : [];
    for (const k of ['paid', 'boost', 'ads', 'img']) f[k] = !!r[k];
    const pr = r.pc && typeof r.pc === 'object' ? r.pc : null, n2 = v => v === '' || v == null || !isFinite(+v) ? null : Math.max(-100, Math.min(1e6, +v));
    f.pc = pr && (n2(pr.min) != null || n2(pr.max) != null) ? { min: n2(pr.min), max: n2(pr.max), tf: NF_PCTF.includes(pr.tf) ? pr.tf : '5m' } : null;
  } else { f.mkt = []; f.quote = []; f.soc = []; f.paid = f.boost = f.ads = f.img = false; f.pc = null; }
  return f;
}
// ---------- v45: Hot / KOL / Smart / Spikes use New's filters + wallet filters; Bonding and Migrated keep their own set ----------
const W_SORT = ['hot', 'new', 'buyers', 'sol', 'mc', 'vol', 'hld', 'fees', 'last', 'pc'];
function wParse(r, full) {
  r = r && typeof r === 'object' ? r : {};
  const f = nfParse(JSON.stringify({ ...r, sort: 'new' }), full);
  if (!(r.age && (r.age.min != null || r.age.max != null))) f.age = null;   // wallet tabs: no age limit unless you set one
  f.sort = full && W_SORT.includes(r.sort) ? r.sort : 'hot'; f.chat = null; f.quote = [];
  if (f.pc && r.pc && ['5m', '30m', '1h', '6h', '24h'].includes(r.pc.tf)) f.pc.tf = r.pc.tf;   // wallet-tab coins also have a 1h change   // chat count + quote token: not in this coin data
  f.wb = ['all', 'both', 'kol', 'smart'].includes(r.wb) ? r.wb : 'all';
  const sr = o => { if (!o || typeof o !== 'object') return null; const c = x => x === '' || x == null || !isFinite(+x) ? null : Math.max(-1e7, Math.min(1e7, +x)); const a = c(o.min), b = c(o.max); return a == null && b == null ? null : { min: a, max: b }; };
  if (full) {
    f.wn = nfRange(r.wn, 1e5); f.holdN = nfRange(r.holdN, 1e5); f.sol = nfRange(r.sol, 1e7); f.big = nfRange(r.big, 1e7); f.net = sr(r.net);
    f.lastb = num(r.lastb, 0, 7 * 86400) || 0; f.nosold = !!r.nosold;
    f.wl = Array.isArray(r.wl) ? r.wl.filter(x => typeof x === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x)).slice(0, 30) : [];
    for (const k of ['btx', 'stx', 'ubr', 'bsr']) f[k] = nfRange(r[k], 1e9);
  } else { f.wn = f.holdN = f.sol = f.big = f.net = f.btx = f.stx = f.ubr = f.bsr = null; f.lastb = 0; f.nosold = false; f.wl = []; }
  return f;
}
const wWallet = f => !!(f.wn || f.holdN || f.sol || f.big || f.net || f.lastb || f.nosold || f.wl.length);
const W_VOL = { '5m': 'm5', '1h': 'h1', '6h': 'h6', '24h': 'h24' }, W_PC = { '5m': '5m', '30m': '30m', '1h': 'h1', '6h': '6h', '24h': '24h' };
function wFails(fx, v, x, m, t, fixedB, fails, vals) {
  const inr = (val, rg) => !rg || (val != null && (rg.min == null || val >= rg.min) && (rg.max == null || val <= rg.max));
  const chk = (k, val) => { if (!fx[k]) return; vals[k] = val; if (!inr(val, fx[k])) fails.push(val == null ? k + '?' : k); };
  if (fx.lpOff.includes(v.lp)) fails.push('lpOff');
  chk('age', v.created ? t - v.created : null); chk('mc', v.mc); chk('liq', v.liq); chk('hld', v.holders); chk('fee', v.fees);
  chk('top', v.top10); chk('dev', v.dev); chk('snp', v.snipers); chk('bun', v.bundlers); chk('ins', v.insiders);
  if (fx.curve) chk('curve', v.stage === 'bond' ? v.curve : null);
  if (fx.vol) { const sv = (m.stv || {})[fx.vol.tf], dv = W_VOL[fx.vol.tf] ? (m.vol || {})[W_VOL[fx.vol.tf]] : null, val = sv ?? dv ?? null; vals.vol = val; if (!inr(val, fx.vol)) fails.push(val == null ? 'vol?' : 'vol'); }
  if (fx.pc) { const pv = v.pc[W_PC[fx.pc.tf]] ?? null; vals.pc = pv; if (!inr(pv, fx.pc)) fails.push(pv == null ? 'pc?' : 'pc'); }
  if (fx.mkt.length && !v.markets.some(k => fx.mkt.includes(k))) fails.push('mkt');
  if (fx.img && !v.img) fails.push('img');
  if (fx.soc.length && !fx.soc.every(k => v.soc[k])) fails.push('soc');
  if (fx.paid && !v.paid) fails.push('paid'); if (fx.boost && !v.boosted) fails.push('boost');
  if (fx.ads && v.ads !== true) fails.push(v.ads === null ? 'ads?' : 'ads');
  chk('btx', v.buys); chk('stx', v.sells); chk('ubr', v.ub); chk('bsr', v.bs);
  if (!fixedB) { if (fx.wb !== 'all' && x.market) fails.push('wb'); else if (fx.wb === 'kol' && !(x.kol > 0)) fails.push('wb'); else if (fx.wb === 'smart' && !(x.smart > 0)) fails.push('wb'); }
  if (wWallet(fx)) {
    if (x.market) fails.push('wallet?');   // whole-market coins have no wallet data → hidden while a wallet filter is on
    else { chk('wn', x.buyers); chk('holdN', x.holding); chk('sol', x.solIn); chk('big', x.big || 0); chk('net', Math.round((x.net || 0) * 100) / 100);
      if (fx.lastb && !(t - x.last <= fx.lastb)) fails.push('lastb');
      if (fx.nosold && x.buyers && x.sold / x.buyers >= 0.5) fails.push('nosold');
      if (fx.wl.length && !(x.w || []).some(z => fx.wl.includes(z.w))) fails.push('wl'); }
  }
}
const nfSec = x => !x ? null : x > 1e12 ? Math.floor(x / 1000) : Math.floor(x);
const nfPc = (r, tf) => {   // price change % for a window — Solana Tracker field names differ by endpoint, so every known shape is read
  for (const src of [r.events, r.priceChanges, r.priceChange, r.price_changes]) { if (!src || typeof src !== 'object') continue; const e = src[tf] ?? src['priceChange' + tf] ?? src['m' + tf]; const v = typeof e === 'number' ? e : e && (e.priceChangePercentage ?? e.change ?? e.pct ?? e.percentage); if (v != null && isFinite(+v)) return +v; }
  const v = r['priceChange_' + tf] ?? r['priceChange' + tf]; return v == null || !isFinite(+v) ? null : +v; };
const nfLp = r => { const n = r.launchpad && (r.launchpad.name || r.launchpad); if (n && typeof n === 'string') return LP_KEY[normLp(n)] || n; for (const [re, name] of SUFFIX_LP) if (re.test(r.mint || '')) return name; return null; };
const nfSoc = (r, k) => { const so = r.socials || {}; const v = so[NF_SOC[k]] ?? r[NF_SOC[k]] ?? (k === 'x' ? so.x : undefined); return !!(v && String(v).trim()); };
function nfRow(r, f) {   // Solana Tracker row → the app's coin card
  const tf = f.vol ? f.vol.tf : '1h', b = r.bundlers || {};
  return { mint: r.mint, sym: r.symbol, name: r.name, img: r.image || null, mc: r.marketCapUsd ?? null, liq: r.liquidityUsd ?? null, vol: r['volume_' + tf] ?? r.volume ?? null,
    created: nfSec((r.tokenDetails && r.tokenDetails.time) || r.createdAt), stage: r.status === 'graduated' ? 'mig' : 'bond', lp: nfLp(r), market: true, wn: 0,
    curve: r.status === 'graduated' ? null : (r.launchpad && r.launchpad.curvePercentage) ?? r.curvePercentage ?? null,
    holders: r.holders ?? null, top10: r.top10 ?? null, dev: r.dev ?? null, snipers: r.snipers ?? null, bundlers: b.percentage ?? null, insiders: r.insiders ?? null,
    buys: r.buys ?? null, sells: r.sells ?? null, fees: r.fees ? (r.fees.totalTrading ?? r.fees.total ?? null) : null, chat: r.communityMessages ?? 0,
    soc: { x: nfSoc(r, 'x'), web: nfSoc(r, 'web'), tg: nfSoc(r, 'tg') }, ch1: nfPc(r, '1h'), pc: { '5m': nfPc(r, '5m'), '30m': nfPc(r, '30m'), '6h': nfPc(r, '6h'), '24h': nfPc(r, '24h') }, dexMarket: r.market || null };
}
function nfParams(f, T) {
  const p = { sortBy: NF_SORT[f.sort], sortOrder: 'desc', limit: 100, minTokenCreatedAt: T - f.age.max };
  if (f.sort === 'vol') p.sortBy = 'volume_' + (f.vol ? f.vol.tf : '1h');
  if (f.age.min) p.maxTokenCreatedAt = T - f.age.min;
  if (f.stage === 'mig') p.status = 'graduated';
  const mm = (k, a, b) => { const r = f[k]; if (!r) return; if (r.min != null) p[a] = r.min; if (r.max != null) p[b] = r.max; };
  mm('mc', 'minMarketCap', 'maxMarketCap'); mm('liq', 'minLiquidity', 'maxLiquidity'); mm('hld', 'minHolders', 'maxHolders'); mm('fee', 'minFeesTrading', 'maxFeesTrading');
  mm('curve', 'minCurvePercentage', 'maxCurvePercentage'); mm('top', 'minTop10', 'maxTop10'); mm('dev', 'minDev', 'maxDev'); mm('snp', 'minSnipers', 'maxSnipers');
  mm('ins', 'minInsiders', 'maxInsiders'); mm('bun', 'minBundlerPercentage', 'maxBundlerPercentage'); mm('chat', 'minCommunityMessages', 'maxCommunityMessages');
  if (f.vol) { if (f.vol.min != null) p['minVolume_' + f.vol.tf] = f.vol.min; if (f.vol.max != null) p['maxVolume_' + f.vol.tf] = f.vol.max; }
  if (f.mkt.length) p.market = f.mkt.join(','); if (f.quote.length) p.quoteToken = f.quote.join(',');
  if (f.img) p.hasImage = true; p.showPriceChanges = true;   // always: the card shows the 1h change
  return p;
}
// every filter is checked again here (search pages can carry a few promoted rows that don't match)
function nfPass(r, f, T, LPS, D) {
  if (!r || !r.mint) return false;
  if (r.mintAuthority || r.freezeAuthority) { D.unsafe++; return false; }                   // safety, always on
  const lp = nfLp(r); if (!lp) { D.noLp++; return false; }                                   // launchpad coins only, always on
  if (LPS.on[lp] === false) { D.lpOff++; return false; }
  const fail = k => { D.by[k] = (D.by[k] || 0) + 1; return false; };
  const inr = (v, rg) => !rg || (v != null && (rg.min == null || v >= rg.min) && (rg.max == null || v <= rg.max));
  const created = nfSec((r.tokenDetails && r.tokenDetails.time) || r.createdAt), age = created ? T - created : null;
  if (!inr(age, f.age)) return fail('age');
  if (f.stage === 'mig' && r.status !== 'graduated') return fail('stage'); if (f.stage === 'bond' && r.status === 'graduated') return fail('stage');
  if (f.lpOff.includes(lp)) return fail('lpOff');
  if (f.mkt.length && !f.mkt.includes(r.market)) return fail('mkt');
  const b = r.bundlers || {}, vals = { mc: r.marketCapUsd, liq: r.liquidityUsd, hld: r.holders, fee: r.fees ? (r.fees.totalTrading ?? r.fees.total) : null, top: r.top10, dev: r.dev, snp: r.snipers, bun: b.percentage, ins: r.insiders, chat: r.communityMessages ?? 0,
    curve: r.status === 'graduated' ? null : (r.launchpad && r.launchpad.curvePercentage) ?? r.curvePercentage };
  for (const k of Object.keys(vals)) if (f[k] && !inr(vals[k], f[k])) return fail(k);
  if (f.vol && !inr(r['volume_' + f.vol.tf], f.vol)) return fail('vol');
  if (f.img && !r.image) return fail('img');
  for (const k of f.soc) if (!nfSoc(r, k)) return fail('soc');
  if (f.pc && !inr(nfPc(r, f.pc.tf), f.pc)) return fail('pc');
  return true;
}
async function stSearch(env, key, p) {
  const qs = Object.entries(p).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
  const r = await fetch('https://data.solanatracker.io/search?' + qs, { headers: { 'x-api-key': key, accept: 'application/json' } }); await bump(env, 'call_stracker');
  if (!r.ok) { const e = new Error('Solana Tracker answered ' + r.status); e.status = r.status; throw e; }
  return r.json();
}
async function newFeed(req, env, s, u, full, later, q) {
  const T = now(), f = nfParse(q.get('f'), full), LPS = await lpState(env, s), dry = q.get('dry') === '1';
  const PAGE = full ? 20 : Math.max(1, +s.free_tokens || 4), BUDGET = dry ? 2 : 10, key = await getKey(env, 'stracker');
  const plan = u ? (isOwner(u, s) ? 'owner' : planActive(u) ? u.plan : 'free') : 'guest';
  const base = { ok: true, tab: 'new', plan, filters: f, maxAge: f.age.max };
  if (!key) return json(req, { ...base, tokens: [], next: null, done: true, stErr: 'No Solana Tracker key' });
  let st = null; try { st = q.get('cur') ? JSON.parse(atob(q.get('cur'))) : null; } catch (e) { st = null; }
  if (!full) st = null;   // free: first page only
  const p = nfParams(f, Math.floor(T / 60) * 60), ck = 'nf:' + JSON.stringify([p, st, PAGE, dry, f.soc, f.pc, f.paid, f.boost, f.ads, f.lpOff, f.stage]);
  MEM.nf = MEM.nf || new Map(); const hit = MEM.nf.get(ck); if (hit && Date.now() - hit.t < 45000) return json(req, await nfWallets(env, hit.j, u, T));
  const D = { checked: 0, noLp: 0, lpOff: 0, unsafe: 0, by: {} }, out = [], seen = new Set();
  let cur = st ? st.c : null, idx = st ? st.i || 0 : 0, calls = 0, next = null, done = false, total = null, lastCreated = null, stErr = null;
  const dexOn = f.paid || f.boost || f.ads, cand = [];
  try {
    outer: while (calls < BUDGET) {
      const j = await stSearch(env, key, cur ? { ...p, cursor: cur } : p); calls++;
      if (total == null && j && typeof j.total === 'number') total = j.total;
      const rows = Array.isArray(j && j.data) ? j.data : [];
      for (let k = idx; k < rows.length; k++) {
        const r = rows[k]; D.checked++; const c = nfSec((r.tokenDetails && r.tokenDetails.time) || r.createdAt); if (c) lastCreated = lastCreated == null ? c : Math.min(lastCreated, c);
        if (seen.has(r.mint) || !nfPass(r, f, T, LPS, D)) continue; seen.add(r.mint);
        const after = k + 1 < rows.length ? { c: cur, i: k + 1 } : j.hasMore && j.nextCursor ? { c: j.nextCursor, i: 0 } : null;
        if (dexOn) cand.push({ r, after }); else out.push(r);
        if (!dexOn && out.length >= PAGE) { next = k + 1 < rows.length ? { c: cur, i: k + 1 } : j.hasMore && j.nextCursor ? { c: j.nextCursor, i: 0 } : null; if (!next) done = true; break outer; }
        if (dexOn && cand.length >= PAGE * 2) { next = k + 1 < rows.length ? { c: cur, i: k + 1 } : j.hasMore && j.nextCursor ? { c: j.nextCursor, i: 0 } : null; if (!next) done = true; break outer; }
      }
      if (!j || !j.hasMore || !j.nextCursor || !rows.length) { done = true; next = null; break; }
      cur = j.nextCursor; idx = 0; next = { c: cur, i: 0 };   // budget used up → See more starts here
    }
  } catch (e) { stErr = String(e.message || e).slice(0, 120); if (e.status === 429 || e.status === 401 || e.status === 403) await logEvent(env, 'error', 'new', stErr, e.status === 429 ? 'Out of Solana Tracker credits or too many calls' : 'Check the Solana Tracker key'); }
  // DEX paid / boosted / ads: DexScreener, checked only for coins that passed everything else (yes / no, no time window)
  let waiting = 0;
  if (dexOn && cand.length) {
    const mints = cand.map(x => x.r.mint), metas = await metaGet(env, mints);
    await dexRefresh(env, mints, metas, new Set(mints));
    if (f.ads) later(stWork(env, mints.slice(0, 40), true).catch(() => 0));
    for (const { r, after } of cand) { const v = view(r.mint, metas[r.mint] || {}, 3600);
      if (f.paid && !v.paid) { D.by.paid = (D.by.paid || 0) + 1; continue; } if (f.boost && !v.boosted) { D.by.boost = (D.by.boost || 0) + 1; continue; }
      if (f.ads && v.ads !== true) { if (v.ads === null) waiting++; D.by.ads = (D.by.ads || 0) + 1; continue; }
      out.push(r); if (out.length >= PAGE) { next = after; done = !after; break; } }
  }
  // markets seen in live data → the DEX / market list in the app
  const mk = [...new Set(out.map(r => r.market).filter(x => typeof x === 'string' && x.length <= 40))];
  if (mk.length) later((async () => { const c = (await cacheGet(env, 'nf:markets', 86400 * 30)) || { m: [] }; const m = [...new Set([...(c.m || []), ...mk])].slice(0, 40); if (m.length !== (c.m || []).length) await cachePut(env, 'nf:markets', { m }); })().catch(() => { }));
  const markets = ((await cacheGet(env, 'nf:markets', 86400 * 30)) || { m: [] }).m || [];
  const tokens = out.slice(0, PAGE).map(r => nfRow(r, f));
  const j = { ...base, tokens, count: tokens.length, more: !!next && !done, next: full && next && !done ? btoa(JSON.stringify(next)) : null, done: done && !next, total, checked: D.checked, checkedTo: lastCreated, calls,
    diag: D, waiting, stErr, markets, quotes: NF_QUOTES, limit: full ? null : PAGE, locked: !full && total ? Math.max(0, total - tokens.length) : 0 };
  if (!stErr) { MEM.nf.set(ck, { t: Date.now(), j }); if (MEM.nf.size > 300) for (const k of [...MEM.nf.keys()].slice(0, 100)) MEM.nf.delete(k); }
  return json(req, await nfWallets(env, j, u, T));
}
// v43: New cards get the same wallet row as Hot — KOL / smart / dev wallets from the site lists (+ your own wallets) that traded these coins, from trades we already saved.
// Added per request after the shared cache (your own wallets are yours only). No extra Solana Tracker / Helius calls.
async function nfWallets(env, j, u, T) {
  const mints = (j.tokens || []).map(t => t.mint); if (!mints.length) return j;
  const uid = u ? u.id : -1, follow = !u || u.follow !== 0, since = T - 864000, by = {};
  const SEL = `t.mint, t.wallet, SUM(CASE WHEN t.side = 'buy' THEN t.sol ELSE 0 END) bsol, SUM(CASE WHEN t.side = 'sell' THEN t.sol ELSE 0 END) ssol,
    SUM(CASE WHEN t.side = 'buy' THEN 1 ELSE 0 END) bn, SUM(CASE WHEN t.side = 'sell' THEN 1 ELSE 0 END) sn, SUM(CASE WHEN t.side = 'buy' THEN t.amt ELSE 0 END) bamt, SUM(CASE WHEN t.side = 'sell' THEN t.amt ELSE 0 END) samt,
    MIN(CASE WHEN t.side = 'buy' THEN t.ts END) bfirst, MAX(CASE WHEN t.side = 'buy' THEN t.ts END) blast, MAX(CASE WHEN t.side = 'sell' THEN t.ts END) slast`;
  const ph = mints.map(() => '?').join(',');
  try {
    const rows = [];
    if (follow) rows.push(...(((await env.DB.prepare(`SELECT ${SEL}, sw.kind, sw.name, sw.handle FROM trades t JOIN site_wallets sw ON sw.wallet = t.wallet AND sw.hidden = 0
      WHERE t.mint IN (${ph}) AND t.ts > ? GROUP BY t.mint, t.wallet LIMIT 2000`).bind(...mints, since).all()).results) || []));
    if (uid >= 0) { const seen = new Set(rows.map(r => r.mint + '|' + r.wallet));
      for (const r of ((await env.DB.prepare(`SELECT ${SEL}, 'mine' kind, uw.name, uw.handle FROM trades t JOIN user_wallets uw ON uw.wallet = t.wallet AND uw.user_id = ?
        WHERE t.mint IN (${ph}) AND t.ts > ? GROUP BY t.mint, t.wallet LIMIT 1000`).bind(uid, ...mints, since).all()).results) || []) if (!seen.has(r.mint + '|' + r.wallet)) rows.push(r); }
    for (const r of rows) {
      if (!r.bn && !r.sn) continue;
      const holding = r.bamt > 0 ? (r.bamt - (r.samt || 0)) / r.bamt > 0.5 : !r.sn;
      const x = by[r.mint] = by[r.mint] || { n: 0, solIn: 0, holding: 0, w: [] };
      x.n++; x.solIn += r.bsol || 0; if (holding) x.holding++;
      const sold = (r.slast || 0) > (r.blast || 0);
      x.w.push({ kind: r.kind, name: r.name || '', x: r.handle || '', ts: r.bfirst || r.slast, lt: Math.max(r.blast || 0, r.slast || 0), act: sold ? 'sell' : 'buy', sol: Math.round((sold ? r.ssol : r.bsol) * 100) / 100 });
    }
  } catch (e) { return j; }
  return { ...j, tokens: j.tokens.map(t => { const x = by[t.mint]; if (!x) return t;
    const w = x.w.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0)), last = x.w.slice().sort((a, b) => b.lt - a.lt)[0];
    return { ...t, wn: x.n, solIn: Math.round(x.solIn * 100) / 100, holding: x.holding, wl: w.slice(0, 6).map(z => ({ kind: z.kind, name: z.name, x: z.x })),
      lm: { name: last.name, x: last.x, kind: last.kind, sol: last.sol, ts: last.lt, act: last.act }, showLm: true }; }) };
}
// ---------- app-wide search: coins (Solana Tracker, any age, biggest first) + wallets from the site lists / your list ----------
async function searchApi(req, env, s, u, q) {
  const raw = String(q.get('q') || '').trim().slice(0, 60), isAddr = isWallet(raw);
  const sort = ['mc', 'vol', 'new', 'old'].includes(q.get('sort')) ? q.get('sort') : 'mc', stage = ['mig', 'bond'].includes(q.get('stage')) ? q.get('stage') : 'all', page = Math.max(1, Math.min(20, +q.get('page') || 1));
  if (raw.length < 2) return json(req, { ok: true, q: raw, coins: [], wallets: [] });
  const ck = 'sq:' + raw.toLowerCase() + ':' + (u ? u.id : 0) + ':' + sort + ':' + stage + ':' + page; MEM.sq = MEM.sq || new Map(); const hit = MEM.sq.get(ck); if (hit && Date.now() - hit.t < 60000) return json(req, hit.j);
  // wallets: name / @handle / address, from the main KOL · Smart · Dev lists and (signed in) your own list
  const like = '%' + raw.replace(/^@/, '').replace(/[%_]/g, '') + '%';
  const site = ((await env.DB.prepare("SELECT wallet, name, handle, kind FROM site_wallets WHERE hidden = 0 AND (wallet = ? OR name LIKE ? OR handle LIKE ?) ORDER BY CASE WHEN wallet = ? THEN 0 WHEN kind = 'kol' THEN 1 ELSE 2 END, name LIMIT 8").bind(raw, like, like, raw).all()).results || [])
    .map(r => ({ w: r.wallet, name: r.name, x: r.handle, kind: r.kind }));
  const mine = u ? ((await env.DB.prepare('SELECT wallet, name, handle FROM user_wallets WHERE user_id = ? AND (wallet = ? OR name LIKE ? OR handle LIKE ?) LIMIT 5').bind(u.id, raw, like, like).all()).results || [])
    .filter(r => !site.some(x => x.w === r.wallet)).map(r => ({ w: r.wallet, name: r.name, x: r.handle, kind: 'mine' })) : [];
  const wallets = [...site, ...mine].slice(0, 8);
  // coins: Solana Tracker search (name, symbol or contract address)
  let coins = [], stErr = null, more = false; const key = await getKey(env, 'stracker');
  if (key) {
    try { const P = { query: raw, sortBy: { mc: 'marketCapUsd', vol: 'volume_24h', new: 'createdAt', old: 'createdAt' }[sort], sortOrder: sort === 'old' ? 'asc' : 'desc', limit: stage === 'bond' ? 30 : 10, page };
      if (stage === 'mig') P.status = 'graduated';
      const j = await stSearch(env, key, P), seen = new Set(); more = !!(j && j.hasMore);
      for (const r of (j && j.data) || []) { if (!r || !r.mint || seen.has(r.mint)) continue; seen.add(r.mint);
        coins.push({ mint: r.mint, sym: r.symbol || '', name: r.name || '', img: r.image || null, mc: r.marketCapUsd ?? null, vol: r.volume_24h ?? null, created: nfSec((r.tokenDetails && r.tokenDetails.time) || r.createdAt),
          stage: r.status === 'graduated' ? 'mig' : 'bond', curve: r.status === 'graduated' ? null : (r.launchpad && r.launchpad.curvePercentage) ?? r.curvePercentage ?? null, lp: nfLp(r) }); }
      const w = raw.toLowerCase().replace(/^\$/, '');   // promoted rows that don't match what was typed are dropped
      const key2 = { mc: c => c.mc || 0, vol: c => c.vol || 0, new: c => c.created || 0, old: c => -(c.created || 1e12) }[sort];
      coins = coins.filter(c => c.mint === raw || (c.name || '').toLowerCase().includes(w) || (c.sym || '').toLowerCase().includes(w))
        .filter(c => stage === 'all' || c.stage === stage).sort((a, b) => key2(b) - key2(a)).slice(0, 10);
    } catch (e) { stErr = String(e.message || e).slice(0, 120); }
  } else stErr = 'No Solana Tracker key';
  // a pasted address: is it a coin or a wallet? (a coin if a coin with that exact address exists — Solana Tracker, else DexScreener)
  let kind = null;
  if (isAddr) {
    if (coins.some(c => c.mint === raw)) kind = 'coin';
    else { try { const metas = await metaGet(env, [raw]); await dexRefresh(env, [raw], metas, new Set()); const v = view(raw, metas[raw] || {}, 3600); if (v.sym || v.mc) { kind = 'coin'; coins.unshift({ mint: raw, sym: v.sym || '', name: v.name || '', img: v.img || null, mc: v.mc ?? null, created: v.created || null, stage: v.stage, lp: v.lp }); } } catch (e) { } }
    if (!kind) kind = 'wallet';
  }
  const out = { ok: true, q: raw, kind, coins, wallets: page > 1 ? [] : wallets, stErr, sort, stage, page, more };
  if (!stErr) MEM.sq.set(ck, { t: Date.now(), j: out }); if (MEM.sq.size > 500) for (const k of [...MEM.sq.keys()].slice(0, 200)) MEM.sq.delete(k);
  return json(req, out);
}
// which filter hides the most coins, and one value for it that brings coins back (only coins that fail just that filter count, so the number is exact)
const sig2 = (x, up) => { if (!(x > 0)) return 0; const p = Math.pow(10, Math.floor(Math.log10(x)) - 1); return Number(((up ? Math.ceil(x / p) : Math.floor(x / p)) * p).toPrecision(12)); };
function hidSummary(f, HID, MISS, ONLY, passN) {
  const by = Object.entries(HID).sort((a, b) => b[1] - a[1]); if (!by.length) return null;
  const [k, n] = by[0], out = { k, n, miss: MISS[k] || 0, by: Object.fromEntries(by.slice(0, 8)), sug: null };
  const r = f[k], L = ONLY[k] || [];
  if (r && typeof r === 'object' && 'min' in r && L.length) {
    const lo = r.min != null ? L.filter(x => x < r.min).sort((a, b) => b - a) : [], hi = r.max != null ? L.filter(x => x > r.max).sort((a, b) => a - b) : [];
    if (lo.length >= hi.length && lo.length) { const v = sig2(lo[Math.floor((lo.length - 1) / 2)]); const c = v > 0 ? lo.filter(x => x >= v).length : lo.length;
      out.sug = v > 0 && v < r.min ? { side: 'min', v, n: passN + c } : { side: 'min', v: null, n: passN + lo.length }; }
    else if (hi.length) { const v = sig2(hi[Math.floor((hi.length - 1) / 2)], true); out.sug = { side: 'max', v, n: passN + hi.filter(x => x <= v).length }; }
  }
  return out;
}

// ---------- live trades: filters (dust, supply transfers, launches), per-wallet activity for the bot check ----------
const pumpLike = m => /(pump|bonk|bags|moon)$/.test(m);   // launchpad tokens with a fixed 1B supply
async function tokenSupply(env, m) {
  if (pumpLike(m)) return 1e9;
  const c = await cacheGet(env, 'sup:' + m, 365 * 86400); if (c && c.v) return c.v;
  const key = await getKey(env, 'helius'); if (!key) return null;
  try { const r = await rpc(env, key, 'getTokenSupply', [m]); const v = r && r.value && (r.value.uiAmount ?? (+r.value.amount / Math.pow(10, r.value.decimals || 0)));
    if (v > 0) { await cachePut(env, 'sup:' + m, { v }); return v; } } catch (e) { }
  return null;
}
function actAdd(w, tr, tiny, mint) {
  const A = MEM.act = MEM.act || new Map(); let x = A.get(w); if (!x) { x = { n: 0, tr: 0, tiny: 0, sol: 0, toks: new Set() }; A.set(w, x); }
  x.n++; if (tr) { x.tr++; x.sol += tr.sol; if (tr.side === 'buy') x.toks.add(tr.m); } if (tiny) x.tiny++; if (mint && !tr) x.toks.add(mint);
}
async function flushAct(env, force) {
  if (!MEM.act || !MEM.act.size) return; if (!force && Date.now() - (MEM.actT || 0) < 300000) return;
  const A = MEM.act; MEM.act = new Map(); MEM.actT = Date.now(); const hr = Math.floor(now() / 3600);
  // only busy wallets are written (3+ events in 5 min) — quiet wallets can't be bots
  const st = env.DB.prepare(`INSERT INTO wallet_act(wallet, hr, n, tr, tiny, sol, toks) VALUES(?, ?, ?, ?, ?, ?, ?) ON CONFLICT(wallet, hr) DO UPDATE SET n = n + excluded.n, tr = tr + excluded.tr, tiny = tiny + excluded.tiny, sol = sol + excluded.sol, toks = toks + excluded.toks`);
  const rows = [...A].filter(([, x]) => x.n >= 3).map(([w, x]) => st.bind(w, hr, x.n, x.tr, x.tiny, Math.round(x.sol * 1000) / 1000, x.toks.size));
  for (let i = 0; i < rows.length; i += 100) await env.DB.batch(rows.slice(i, i + 100));
}
async function hookWork(env, s, txt, later) {
  let list = []; try { list = JSON.parse(txt); } catch (e) { }
  if (!Array.isArray(list)) list = [list];
  const T = await tracked(env), rows = [], seen = new Set(), launches = [], xfers = [];
  const swaps = s.rx_swaps !== '0', creates = s.rx_creates !== '0', xfOn = s.rx_xfers !== '0';
  const minSol = s.rx_min_on === '0' ? 0 : Math.max(0, +s.rx_min_sol || 0), supPct = s.rx_supply_on === '0' ? 0 : Math.max(0, +s.rx_supply || 0);
  let dust = 0, inN = 0; const cnt = {};
  for (const tx of list) {
    if (!tx || !tx.signature || tx.transactionError) continue; inN++;
    const tt = tx.tokenTransfers || [];
    const who = new Set([tx.feePayer, ...tt.flatMap(x => [x.fromUserAccount, x.toUserAccount]), ...(tx.accountData || []).map(a => a.account)]);
    for (const w of who) { if (!w || !T.has(w)) continue;
      cnt[w] = (cnt[w] || 0) + 1;
      const tr = parseTrade(tx, w), k = tx.signature + w;
      const moved = tt.find(x => x && !SKIP_MINTS.has(x.mint) && (x.toUserAccount === w || x.fromUserAccount === w));
      actAdd(w, tr, !tr && moved && Math.abs(((tx.accountData || []).find(a => a.account === w) || {}).nativeBalanceChange || 0) < 1e7, moved && moved.mint);
      if (tr) { if (!swaps || seen.has(k)) continue; if (tr.sol < minSol) { dust++; continue; } seen.add(k); rows.push([tx.timestamp || now(), w, tr.m, tr.side, Math.round(tr.sol * 1000) / 1000, tx.signature, tr.amt || 0, 0]); continue; }
      // tokens received for free (no SOL paid) — kept only when it's a big share of the supply
      if (xfOn && supPct > 0) { const solCh = ((tx.accountData || []).find(a => a.account === w) || {}).nativeBalanceChange || 0;
        if (solCh > -1e7) for (const x of tt) if (x && x.toUserAccount === w && x.fromUserAccount && x.fromUserAccount !== w && !SKIP_MINTS.has(x.mint) && +x.tokenAmount > 0)
          xfers.push({ ts: tx.timestamp || now(), w, m: x.mint, amt: +x.tokenAmount, from: x.fromUserAccount, sig: tx.signature }); }
    }
    // a tracked wallet created a token: labelled CREATE / MINT, or tokens minted fresh (no sender) in a tx it paid for
    if (creates && tx.feePayer && T.has(tx.feePayer) && !/NFT|CANDY|COMPRESSED/.test(String(tx.type || ''))) {
      const minted = [...new Set(tt.filter(x => x && !x.fromUserAccount && !SKIP_MINTS.has(x.mint) && +x.tokenAmount >= 1e7).map(x => x.mint))];
      const ms = /CREATE|MINT/.test(String(tx.type || '')) ? [...new Set(tt.map(x => x && x.mint).filter(m => m && !SKIP_MINTS.has(m)))] : minted;
      if (ms.length === 1) launches.push([ms[0], tx.feePayer, tx.timestamp || now(), tx.signature]);
    }
  }
  // supply share for free transfers (launchpad tokens = 1B; others looked up once and saved)
  const byKey = {}; for (const x of xfers) { const k = x.sig + x.w + x.m; byKey[k] = byKey[k] ? { ...byKey[k], amt: byKey[k].amt + x.amt } : x; }
  let looked = 0;
  for (const x of Object.values(byKey)) { if (!pumpLike(x.m) && looked >= 20) continue; if (!pumpLike(x.m)) looked++;
    const sup = await tokenSupply(env, x.m); if (!sup) continue; const pct = x.amt / sup * 100;
    if (pct >= supPct) rows.push([x.ts, x.w, x.m, 'recv', 0, x.sig, x.amt, Math.round(pct * 100) / 100]); else dust++; }
  if (s.hook_dirty === '1' && now() - (+s.hook_synced || 0) >= 30) { await setSetting(env, 'hook_dirty', '0'); later(syncHook(env, '').catch(() => { })); }
  await queueTrades(env, rows, launches, later);
  await bump(env, 'hook_in', inN); if (rows.length) { await bump(env, 'trades', rows.length); await bump(env, 'hook_saved', rows.length); } if (dust) await bump(env, 'hook_dust', dust);
  await flushAct(env);   // old rows are deleted by the 5-minute cron in small steps (cleanOld), never here
  await floodGuard(env, s, cnt, later);
}
// v44 flood guard. Helius charges 1 credit per event before the server sees it, so the only real saving is fewer wallets on the webhook.
// (1) a site wallet sending more than fl_hr events in one hour → Bot list (why 'flood') and off the webhook at the next sync (≤ 30 s)
// (2) events today over fl_day → live tracking turns itself off until the next UTC day (cron turns it back on)
async function floodGuard(env, s, cnt, later) {
  const hr = Math.floor(now() / 3600);
  if (s.fl_on !== '0') {
    const F = MEM.fl = MEM.fl && MEM.fl.hr === hr ? MEM.fl : { hr, c: new Map(), done: new Set() }, lim = Math.max(5, +s.fl_hr || 50), hit = [];
    for (const [w, n] of Object.entries(cnt)) { const v = (F.c.get(w) || 0) + n; F.c.set(w, v); if (v > lim && !F.done.has(w)) { F.done.add(w); hit.push([w, v]); } }
    if (F.c.size > 60000) F.c = new Map();
    if (hit.length) {
      const st = env.DB.prepare("UPDATE site_wallets SET hidden = 2, bot_why = 'flood', bot_at = ?, bot_n = ?, bot_avg = 0, bot_toks = 0 WHERE wallet = ? AND hidden = 0 AND keep = 0");
      let n = 0; try { const res = await env.DB.batch(hit.map(([w, v]) => st.bind(now(), v, w))); n = res.reduce((a, r) => a + ((r && r.meta && r.meta.changes) || 0), 0); } catch (e) { for (const [w] of hit) F.done.delete(w); }
      if (n) { TRACKED.t = 0; await bump(env, 'flood_cut', n); hookLater(env, s, later); }
    }
  }
  if (s.fl_day_on !== '0' && s.hook_id && s.fl_ok !== dayOf()) {
    const day = dayOf(), D = MEM.flD = MEM.flD && MEM.flD.day === day ? MEM.flD : { day, base: 0, at: 0 };
    if (Date.now() - D.at > 60000 || !caching()) { const r = await env.DB.prepare("SELECT n FROM stats WHERE day = ? AND k = 'hook_in'").bind(day).first().catch(() => null); D.base = (r && r.n) || 0; D.at = Date.now(); }
    const total = D.base + (caching() ? MEM.bumps[day + '|hook_in'] || 0 : 0), lim = Math.max(1000, +s.fl_day || 25000);
    if (total > lim && !D.off) { D.off = true; await hookOff(env, s); await setSetting(env, 'fl_off', day);
      await logEvent(env, 'error', 'tracking', `Daily limit reached: ${total.toLocaleString('en-US')} events today (limit ${lim.toLocaleString('en-US')}). Live tracking is off until 00:00 UTC (5:30 AM India).`, 'Raise the daily limit in Site control, or remove busy wallets'); }
  }
}
async function hookOff(env, s) {
  const key = await getKey(env, 'helius');
  if (s.hook_id && key) { try { await fetch(`https://api.helius.xyz/v0/webhooks/${s.hook_id}?api-key=${encodeURIComponent(key)}`, { method: 'DELETE' }); } catch (e) { } }
  await setSetting(env, 'hook_id', ''); TRACKED.t = 0;
}
// v44: Helius can send many deliveries a second. Writing each one straight to D1 overloaded it ("Too many resources consumed within a 10 second window").
// Now trades and launches wait in memory and are written together every 5 s in a few batches; if D1 is busy they stay queued and go with the next write.
async function queueTrades(env, rows, launches, later) {
  const Q = MEM.tq = MEM.tq || { rows: [], launches: [], timer: false };
  Q.rows.push(...rows); Q.launches.push(...launches);
  if (Q.rows.length > 30000) Q.rows.splice(0, Q.rows.length - 30000);   // never let memory grow without limit
  if (!caching()) return flushTrades(env);
  if (Q.timer) return; Q.timer = true;
  later((async () => { try { for (let i = 0; i < 4; i++) { await new Promise(r => setTimeout(r, i ? 4000 : 5000)); await flushTrades(env); if (!Q.rows.length && !Q.launches.length) break; } } catch (e) { } finally { Q.timer = false; } })());   // retries a few times if D1 was busy
}
async function flushTrades(env) {
  const Q = MEM.tq; if (!Q || Q.busy) return; Q.busy = true;
  try {
    const ls = Q.launches.splice(0), rows = Q.rows.splice(0);
    const sl = env.DB.prepare('INSERT OR IGNORE INTO dev_launch(mint, wallet, ts, sig) VALUES(?, ?, ?, ?)'), st = env.DB.prepare('INSERT OR IGNORE INTO trades(ts, wallet, mint, side, sol, sig, amt, pct) VALUES(?, ?, ?, ?, ?, ?, ?, ?)');
    if (ls.length) { try { await env.DB.batch(ls.map(r => sl.bind(...r))); } catch (e) { Q.launches.unshift(...ls); } }
    for (let i = 0; i < rows.length; i += 400) {
      try { await env.DB.batch(rows.slice(i, i + 400).map(r => st.bind(...r))); }
      catch (e) { Q.rows.unshift(...rows.slice(i)); Q.err = String(e && e.message || e).slice(0, 160); break; }   // D1 busy → keep the rest for the next write
    }
  } finally { Q.busy = false; }
}
// old data out in small steps (every 5 minutes from the cron) so one huge DELETE never blocks D1
async function cleanOld(env) {
  const t = now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM trades WHERE id IN (SELECT id FROM trades WHERE ts < ? LIMIT 4000)').bind(t - 48 * 3600),
    env.DB.prepare('DELETE FROM dev_launch WHERE rowid IN (SELECT rowid FROM dev_launch WHERE ts < ? LIMIT 2000)').bind(t - 7 * 86400),
    env.DB.prepare('DELETE FROM wallet_act WHERE rowid IN (SELECT rowid FROM wallet_act WHERE hr < ? LIMIT 4000)').bind(Math.floor(t / 3600) - 48)]);
}
// ---------- bot check: busy wallets in the last 24 h → Bot list (stops watching them) ----------
const BOT0 = { perDay: { on: 1, v: 300 }, toks: { on: 1, v: 100 }, avg: { on: 1, v: 0.01 }, flip: { on: 0, v: 10 } };
function botRules(s) { let r = {}; try { r = JSON.parse(s.botrules || '{}') || {}; } catch (e) { } const out = JSON.parse(JSON.stringify(BOT0));
  for (const k of Object.keys(out)) if (r[k]) { if ('on' in r[k]) out[k].on = r[k].on ? 1 : 0; if (isFinite(+r[k].v)) out[k].v = +r[k].v; } return out; }
async function botStats(env, ws) {   // 24 h numbers for wallets (activity table + saved trades)
  const hr = Math.floor(now() / 3600) - 24, out = {};
  const q = ws ? `AND wallet IN (${ws.map(() => '?').join(',')})` : '';
  for (const r of (await env.DB.prepare(`SELECT wallet, SUM(n) n, SUM(tr) tr, SUM(tiny) tiny, SUM(sol) sol, SUM(toks) toks FROM wallet_act WHERE hr > ? ${q} GROUP BY wallet ${ws ? '' : 'HAVING SUM(n) >= 50'}`).bind(hr, ...(ws || [])).all()).results || [])
    out[r.wallet] = { n: r.n, tr: r.tr, tiny: r.tiny, sol: r.sol, toks: r.toks, avg: r.tr + r.tiny ? r.sol / (r.tr + r.tiny) : null, flip: null };
  return out;
}
async function flipSecs(env, w) {   // fastest buy→sell of the same token in the last 24 h
  const L = (await env.DB.prepare('SELECT ts, mint, side FROM trades WHERE wallet = ? AND ts > ? ORDER BY ts LIMIT 2000').bind(w, now() - 86400).all()).results || [];
  const lastBuy = {}; let best = null, n = 0;
  for (const t of L) { if (t.side === 'buy') lastBuy[t.mint] = t.ts; else if (t.side === 'sell' && lastBuy[t.mint] != null) { const d = t.ts - lastBuy[t.mint]; best = best == null ? d : Math.min(best, d); if (d <= 60) n++; } }
  return { best, quick: n };
}
async function botSweep(env, force) {
  const s = await getSettings(env); if (!force && now() - (+s.bot_swept || 0) < 1800) return { skipped: true };
  await setSetting(env, 'bot_swept', now()); await flushAct(env, true);
  const R = botRules(s), st = await botStats(env), site = {};
  const ws = Object.keys(st);
  for (let i = 0; i < ws.length; i += 90) { const part = ws.slice(i, i + 90); for (const r of (await env.DB.prepare(`SELECT wallet, keep FROM site_wallets WHERE hidden = 0 AND wallet IN (${part.map(() => '?').join(',')})`).bind(...part).all()).results || []) site[r.wallet] = r; }
  const flag = [];
  for (const w of Object.keys(site)) { if (site[w].keep) continue; const x = st[w], why = [];
    if (R.perDay.on && x.n > R.perDay.v) why.push('nonstop'); if (R.toks.on && x.toks > R.toks.v) why.push('spam');
    if (R.avg.on && x.avg != null && x.tr + x.tiny >= 20 && x.avg < R.avg.v) why.push('tiny');
    if (R.flip.on && x.tr >= 20) { const f = await flipSecs(env, w); if (f.best != null && f.best <= R.flip.v && f.quick >= 5) why.push('flip'); }
    if (why.length) flag.push([w, why.join(','), x]); }
  const T = now();
  for (let i = 0; i < flag.length; i += 50) await env.DB.batch(flag.slice(i, i + 50).map(([w, why, x]) => env.DB.prepare('UPDATE site_wallets SET hidden = 2, bot_why = ?, bot_at = ?, bot_n = ?, bot_avg = ?, bot_toks = ? WHERE wallet = ? AND hidden = 0 AND keep = 0').bind(why, T, x.n, Math.round((x.avg || 0) * 10000) / 10000, x.toks, w)));
  let del = 0; const days = +s.bot_del_days || 0;
  if (days > 0) { const r = await env.DB.prepare('DELETE FROM site_wallets WHERE hidden = 2 AND bot_at > 0 AND bot_at < ?').bind(T - days * 86400).run(); del = (r.meta && r.meta.changes) || 0; }
  if (flag.length || del) { TRACKED.t = 0; if (MEM.base) MEM.base.clear(); await setSetting(env, 'hook_dirty', '1');
    await logEvent(env, 'info', 'wallets', `Bot check: ${flag.length} wallet${flag.length === 1 ? '' : 's'} moved to Bot${del ? `, ${del} deleted after ${days} days` : ''}`); }
  return { flagged: flag.length, deleted: del };
}

// ---------- Scan for bots: checks each watched site wallet with Helius (last 1,000 signatures) — works without the webhook ----------
async function scanState(env) { const s = await getSettings(env); try { return JSON.parse(s.botscan || '{}') || {}; } catch (e) { return {}; } }
async function scanSave(env, st) { await setSetting(env, 'botscan', JSON.stringify(st)); }
// own transactions per day: count of the last 1,000 signatures in 24 h (a fast burst counts as at most 1,000 an hour),
// then — only if that's over the limit — 10 sample transactions decide how many the wallet signed itself (spam sent TO big wallets doesn't count)
async function txPerDay(env, key, w, lim) {
  const L = (await rpc(env, key, 'getSignaturesForAddress', [w, { limit: 1000 }]) || []).filter(x => x && x.blockTime), T = now();
  const D = L.filter(x => x.blockTime >= T - 86400);
  let all = D.length;
  if (L.length >= 1000 && D.length >= 1000) { const span = Math.max(3600, T - L[L.length - 1].blockTime); all = Math.round(1000 * 86400 / span); }
  if (all <= lim) return { n: all, all, own: null };
  const pick = []; for (let i = 0; i < 10; i++) pick.push(D[Math.floor(i * D.length / 10)].signature);
  let seen = 0, own = 0;
  await Promise.all(pick.map(async sg => { try {
    const tx = await rpc(env, key, 'getTransaction', [sg, { encoding: 'json', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]);
    const m = tx && tx.transaction && tx.transaction.message; if (!m || !m.accountKeys) return;
    const k = (m.header && m.header.numRequiredSignatures) || 1, signers = m.accountKeys.slice(0, k).map(x => typeof x === 'string' ? x : x.pubkey);
    seen++; if (signers.includes(w)) own++;
  } catch (e) { } }));
  if (seen < 5) throw new Error('not enough samples');
  return { n: Math.round(all * own / seen), all, own: Math.round(own / seen * 100) };
}
async function botScanStep(env, max) {
  const st = await scanState(env); if (!st.on) return st;
  const key = await getKey(env, 'helius'); if (!key) { st.on = 0; st.err = 'Add a Helius key first'; st.ended = now(); await scanSave(env, st); return st; }
  if (MEM.scanBusy && Date.now() - MEM.scanBusy < 60000) return st; MEM.scanBusy = Date.now();
  try {
    const R = botRules(await getSettings(env)), lim = R.perDay.v || 300, t0 = Date.now();
    let done = 0;
    while (done < max && Date.now() - t0 < 20000) {
      if (done && !(await scanState(env)).on) { st.on = 0; break; }   // owner tapped Stop
      const rows = ((await env.DB.prepare('SELECT wallet FROM site_wallets WHERE hidden = 0 AND keep = 0 AND wallet > ? ORDER BY wallet LIMIT 25').bind(st.cur || '').all()).results || []).map(r => r.wallet);
      if (!rows.length) { st.on = 0; st.ended = now(); break; }
      const flag = [];
      for (let i = 0; i < rows.length; i += 2) {   // 2 wallets at a time (each busy one samples 10 transactions) — Helius free allows 10 calls a second
        await Promise.all(rows.slice(i, i + 2).map(async w => { try { const r = await txPerDay(env, key, w, lim); if (r.n > lim) flag.push([w, r.n]); else { st.ok = (st.ok || 0) + 1; if (r.own != null) st.spam = (st.spam || 0) + 1; } } catch (e) { st.fail = (st.fail || 0) + 1; } }));
      }
      if (flag.length) await env.DB.batch(flag.map(([w, n]) => env.DB.prepare("UPDATE site_wallets SET hidden = 2, bot_why = 'nonstop', bot_at = ?, bot_n = ?, bot_avg = 0, bot_toks = 0 WHERE wallet = ? AND hidden = 0 AND keep = 0").bind(now(), n, w)));
      st.found = (st.found || 0) + flag.length; st.done = (st.done || 0) + rows.length; st.cur = rows[rows.length - 1]; done += rows.length;
      await scanSave(env, st);
    }
    if (!st.on) { TRACKED.t = 0; if (MEM.base) MEM.base.clear(); if (st.found) await setSetting(env, 'hook_dirty', '1');
      await logEvent(env, 'info', 'wallets', `Bot scan finished: ${st.found || 0} bots found, ${st.ok || 0} normal, ${st.fail || 0} couldn't check`); }
    await scanSave(env, st);
  } finally { MEM.scanBusy = 0; }
  return st;
}
async function scanView(env, st) {
  const w = await env.DB.prepare("SELECT SUM(hidden = 0) watch, SUM(hidden = 0 AND keep = 0) todo, SUM(hidden = 2 AND bot_at >= ?) scanbots FROM site_wallets").bind(st.started || 0).first();
  const u = await env.DB.prepare('SELECT COUNT(DISTINCT wallet) n FROM user_wallets').first();
  return { ...st, cur: undefined, todo: w.todo || 0, watch: (w.watch || 0) + (u.n || 0), bots: st.started ? w.scanbots || 0 : 0 };
}

// ---------- small helpers for the holders data ----------
const walletLimit = (s, full) => { if (full) { const p = +s.paid_wallets; return p > 0 ? p : null; } return Math.max(1, +s.free_wallets || 5); };   // null = unlimited
async function stCall(env, key, p, post) {
  try { const r = await fetch('https://data.solanatracker.io' + p, post ? { method: 'POST', headers: { 'x-api-key': key, accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify(post) }
      : { headers: { 'x-api-key': key, accept: 'application/json' } });
    await bump(env, 'call_stracker'); return { s: r.status, j: r.ok ? await r.json().catch(() => null) : null }; } catch (e) { return { s: 0, j: null }; }
}
// cache: memory first, then the database (one row per key)
async function cacheGet(env, k, maxAge) {
  const T = now(), c = caching() && MEM.api && MEM.api.get(k); if (c && T - c.t < maxAge) return c.j;
  const r = await env.DB.prepare('SELECT j, t FROM api_cache WHERE k = ?').bind(k).first(); if (!r || T - r.t >= maxAge) return null;
  let j = null; try { j = JSON.parse(r.j); } catch (e) { return null; } if (caching()) { (MEM.api = MEM.api || new Map()).set(k, { j, t: r.t }); } return j;
}
async function cachePut(env, k, j) {
  const T = now(); if (caching()) { MEM.api = MEM.api || new Map(); MEM.api.set(k, { j, t: T }); if (MEM.api.size > 3000) for (const kk of [...MEM.api.keys()].slice(0, 1000)) MEM.api.delete(kk); }
  await env.DB.prepare('INSERT INTO api_cache(k, j, t) VALUES(?, ?, ?) ON CONFLICT(k) DO UPDATE SET j = excluded.j, t = excluded.t').bind(k, JSON.stringify(j), T).run();
}
async function walletWorth(env, key, w, px) {
  const r2 = await rpc(env, key, 'getAssetsByOwner', { ownerAddress: w, page: 1, limit: 1000, displayOptions: { showFungible: true, showNativeBalance: true } });
  const nb = (r2 && r2.nativeBalance) || {}; let usd = 0;
  for (const it of (r2 && r2.items) || []) { const p2 = it && it.token_info && it.token_info.price_info; if (p2 && typeof p2.total_price === 'number' && isFinite(p2.total_price)) usd += p2.total_price; }
  const solAmt = (nb.lamports || 0) / 1e9 + usd / px.usd;
  await env.DB.prepare('INSERT INTO wallet_worth(wallet, sol, t) VALUES(?, ?, ?) ON CONFLICT(wallet) DO UPDATE SET sol = excluded.sol, t = excluded.t').bind(w, solAmt, now()).run(); return solAmt;
}

// who first sent SOL to a wallet (its funder): oldest transaction, from Helius. Wallets with 1,000+ transactions are marked '-' (too old to tell).
async function walletFunder(env, key, w) {
  const sigs = await rpc(env, key, 'getSignaturesForAddress', [w, { limit: 1000 }]);
  if (!Array.isArray(sigs)) throw new Error('no history');
  let funder = '', sol = null, ts = null;
  if (sigs.length >= 1000) funder = '-';
  else if (sigs.length) {
    const first = sigs[sigs.length - 1];
    const tx = await rpc(env, key, 'getTransaction', [first.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }]);
    const msg = (tx && tx.transaction && tx.transaction.message) || {};
    const ins = [...(msg.instructions || []), ...(((tx && tx.meta && tx.meta.innerInstructions) || []).flatMap(x => (x && x.instructions) || []))];
    const tr = ins.find(i => i && i.parsed && i.parsed.type === 'transfer' && i.parsed.info && i.parsed.info.destination === w && i.parsed.info.lamports);
    if (tr) { funder = tr.parsed.info.source; sol = tr.parsed.info.lamports / 1e9; }
    else { const k0 = (msg.accountKeys || [])[0], fp = k0 && (k0.pubkey || k0); if (fp && fp !== w) funder = String(fp); }
    ts = (tx && tx.blockTime) || first.blockTime || null;
  }
  await env.DB.prepare('INSERT INTO wallet_funder(wallet, funder, sol, ts, t) VALUES(?, ?, ?, ?, ?) ON CONFLICT(wallet) DO UPDATE SET funder = excluded.funder, sol = excluded.sol, ts = excluded.ts, t = excluded.t').bind(w, funder, sol, ts, now()).run();
  return { funder, sol, ts };
}
// funders for many wallets: saved ones first, then up to ~5 s of lookups now, the rest in the background
async function funders(env, ws, later) {
  const out = {}, want = [...new Set(ws.filter(Boolean))];
  for (let i = 0; i < want.length; i += 90) { const part = want.slice(i, i + 90);
    for (const r of (await env.DB.prepare(`SELECT wallet, funder, sol, ts, t FROM wallet_funder WHERE wallet IN (${part.map(() => '?').join(',')})`).bind(...part).all()).results || [])
      if (r.funder || now() - r.t < 86400) out[r.wallet] = r; }   // "no history yet" is looked up again after a day
  const miss = want.filter(w => !out[w]), key = await getKey(env, 'helius');
  if (!key || !miss.length) return { f: out, pending: false };
  const T0 = Date.now(); let i = 0, bad = false;
  for (; i < miss.length && Date.now() - T0 < 5000; i += 4) {
    const got = await Promise.all(miss.slice(i, i + 4).map(w => walletFunder(env, key, w).then(r => [w, r]).catch(() => null)));
    for (const g of got) if (g) out[g[0]] = { wallet: g[0], ...g[1] }; else bad = true;
    if (bad) break;
  }
  const rest = miss.slice(i).filter(w => !out[w]);
  if (rest.length && !bad && later) later((async () => { for (const w of rest.slice(0, 120)) { try { await walletFunder(env, key, w); } catch (e) { return; } await sleep(120); } })());
  return { f: out, pending: rest.length > 0 && !bad };
}

// ---------- public app API ----------
const short4 = w => w.slice(0, 4) + '…' + w.slice(-4);
async function publicApi(req, env, path, s, u, full, later) {
  const DB = env.DB, t = now(), q = new URL(req.url).searchParams, b = req.method === 'POST' ? await body(req) : {};
  const FREE = Math.max(1, +s.free_tokens || 4), uid = u ? u.id : -1, follow = !u || u.follow !== 0;
  const plan = u ? (isOwner(u, s) ? 'owner' : planActive(u) ? u.plan : 'free') : 'guest';
  const scope = follow ? '' : ' AND uw.wallet IS NOT NULL';   // "follow site KOLs" off → only the user's own wallets

  if (path === '/api/feed' && q.get('tab') === 'dev' && !rulesOf(s).dev.tab.on && !(u && isOwner(u, s))) return json(req, { ok: true, tab: 'dev', off: true, tokens: [], locked: 0 });
  if (path === '/api/feed' && q.get('tab') === 'new') return newFeed(req, env, s, u, full, later, q);
  if (path === '/api/search' && req.method === 'GET') return searchApi(req, env, s, u, q);
  if (path === '/api/feed' && ['new', 'hot', 'spikes', 'kol', 'smart', 'mine', 'dev'].includes(q.get('tab')) && (q.get('tab') !== 'mine' || u)) return hotFeed(req, env, s, u, full, later, q, q.get('tab') === 'spikes');
  if (path === '/api/feed') {
    const tab = ['hot', 'kol', 'smart', 'spikes', 'mine'].includes(q.get('tab')) ? q.get('tab') : 'hot';
    const win = tab === 'spikes' ? 900 : Math.min(86400, Math.max(900, +q.get('win') || 14400));
    const having = { hot: 'kol + smart + mine >= 1', kol: 'kol >= 1', smart: 'smart >= 1', spikes: 'buys >= 3', mine: 'mine >= 1' }[tab];
    const order = { hot: 'kol * 3 + smart + mine * 2 DESC, last DESC', kol: 'kol DESC, last DESC', smart: 'smart DESC, last DESC', spikes: 'buys DESC, last DESC', mine: 'mine DESC, last DESC' }[tab];
    const rows = (await DB.prepare(`SELECT t.mint,
        COUNT(DISTINCT CASE WHEN t.side = 'buy' AND sw.kind = 'kol' THEN t.wallet END) kol,
        COUNT(DISTINCT CASE WHEN t.side = 'buy' AND sw.kind = 'smart' THEN t.wallet END) smart,
        COUNT(DISTINCT CASE WHEN t.side = 'buy' AND uw.wallet IS NOT NULL THEN t.wallet END) mine,
        SUM(t.side = 'buy') buys, SUM(t.side = 'sell') sells, ROUND(SUM(CASE WHEN t.side = 'buy' THEN t.sol ELSE 0 END), 2) solIn,
        ROUND(SUM(CASE WHEN t.side = 'sell' THEN t.sol ELSE 0 END), 2) solOut, MIN(t.ts) first, MAX(t.ts) last
      FROM trades t LEFT JOIN site_wallets sw ON sw.wallet = t.wallet AND sw.hidden = 0 LEFT JOIN user_wallets uw ON uw.wallet = t.wallet AND uw.user_id = ?
      WHERE t.ts > ?${scope} AND (sw.wallet IS NOT NULL OR uw.wallet IS NOT NULL) GROUP BY t.mint HAVING ${having} ORDER BY ${order} LIMIT 60`).bind(uid, t - win).all()).results || [];
    const vis = full ? rows : rows.slice(0, FREE), locked = rows.length - vis.length;
    if (vis.length) {
      const by = (await DB.prepare(`SELECT t.mint, t.wallet, MIN(t.ts) ts, ROUND(SUM(t.sol), 2) sol, sw.kind, sw.name, sw.handle, uw.name uname
        FROM trades t LEFT JOIN site_wallets sw ON sw.wallet = t.wallet AND sw.hidden = 0 LEFT JOIN user_wallets uw ON uw.wallet = t.wallet AND uw.user_id = ?
        WHERE t.ts > ? AND t.side = 'buy' AND t.mint IN (${vis.map(() => '?').join(',')}) AND (sw.wallet IS NOT NULL OR uw.wallet IS NOT NULL) GROUP BY t.mint, t.wallet ORDER BY ts`)
        .bind(uid, t - win, ...vis.map(r => r.mint)).all()).results || [];
      const m = {}; for (const x of by) (m[x.mint] = m[x.mint] || []).push({ w: x.wallet, name: x.name || x.uname || '', x: x.handle || '', kind: x.uname != null && !x.kind ? 'mine' : x.kind || 'smart', sol: x.sol, ts: x.ts });
      vis.forEach(r => { r.buyers = (m[r.mint] || []).slice(0, full ? 12 : 3); });
    }
    return json(req, { ok: true, tab, win, plan, limit: full ? null : FREE, tokens: vis, locked });
  }

  if (path === '/api/trades') {
    const f = ['all', 'kol', 'smart', 'mine'].includes(q.get('f')) ? q.get('f') : 'all';
    const cond = { all: '(sw.wallet IS NOT NULL OR uw.wallet IS NOT NULL)', kol: "sw.kind = 'kol'", smart: "sw.kind = 'smart'", mine: 'uw.wallet IS NOT NULL' }[f];
    const rows = (await DB.prepare(`SELECT t.id, t.ts, t.wallet, t.mint, t.side, t.sol, t.sig, t.pct, sw.kind, sw.name, sw.handle, uw.name uname FROM trades t
      LEFT JOIN site_wallets sw ON sw.wallet = t.wallet AND sw.hidden = 0 LEFT JOIN user_wallets uw ON uw.wallet = t.wallet AND uw.user_id = ?
      WHERE t.ts > ? AND ${cond}${scope} ORDER BY t.id DESC LIMIT 60`).bind(uid, t - 86400).all()).results || [];
    const out = rows.map(r => ({ ts: r.ts, w: r.wallet, mint: r.mint, side: r.side, sol: r.sol, sig: r.sig, pct: r.pct || 0, name: r.name || r.uname || '', x: r.handle || '', kind: r.uname != null && !r.kind ? 'mine' : r.kind || 'smart' }));
    const vis = full ? out : out.slice(0, FREE);
    return json(req, { ok: true, plan, limit: full ? null : FREE, trades: vis, locked: out.length - vis.length });
  }

  if (path === '/api/token') {
    const mint = q.get('mint') || '';
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) return fail(req, 400, 'Not a valid token');
    const rows = (await DB.prepare(`SELECT t.ts, t.wallet, t.side, t.sol, t.pct, sw.kind, sw.name, sw.handle, uw.name uname FROM trades t
      LEFT JOIN site_wallets sw ON sw.wallet = t.wallet AND sw.hidden = 0 LEFT JOIN user_wallets uw ON uw.wallet = t.wallet AND uw.user_id = ?
      WHERE t.mint = ? AND t.ts > ? AND (sw.wallet IS NOT NULL OR uw.wallet IS NOT NULL)${scope} ORDER BY t.ts DESC LIMIT 80`).bind(uid, mint, t - 86400).all()).results || [];
    const out = rows.map(r => ({ ts: r.ts, w: r.wallet, side: r.side, sol: r.sol, pct: r.pct || 0, name: r.name || r.uname || '', x: r.handle || '', kind: r.uname != null && !r.kind ? 'mine' : r.kind || 'smart' }));
    const vis = full ? out : out.slice(0, FREE);
    // token header data: market numbers, launchpad, socials (real links), volume + change per time frame
    const metas = await metaGet(env, [mint]); let m = metas[mint] || {};
    if (!m._dt || t - m._dt > 60) { await dexRefresh(env, [mint], metas, new Set([mint])); m = metas[mint] || {}; }
    if (!m._st || t - m._st > 240) later(stWork(env, [mint], false).catch(() => 0));
    const v = view(mint, m, 3600), ln = { ...(m.lnS || {}), ...(m.lnD || {}) }, sv = m.stv || {}, sp = m.stp || {}, dv = m.vol || {}, dp = m.pc || {};
    const token = { mint, sym: v.sym, name: v.name, img: v.img, mc: v.mc, liq: v.liq, lp: v.lp, stage: v.stage, created: v.created, url: v.url, pair: v.pair, links: ln,
      vol: { '5m': sv['5m'] ?? dv.m5 ?? null, '30m': sv['30m'] ?? null, '1h': sv['1h'] ?? dv.h1 ?? null, '4h': sv['4h'] ?? null, '24h': sv['24h'] ?? dv.h24 ?? null },
      pc: { '5m': sp['5m'] ?? dp.m5 ?? null, '30m': sp['30m'] ?? m.pc30 ?? m.pc30e ?? null, '1h': sp['1h'] ?? dp.h1 ?? null, '4h': sp['4h'] ?? null, '24h': sp['24h'] ?? dp.h24 ?? null } };
    return json(req, { ok: true, plan, token, trades: vis, locked: out.length - vis.length, buys: rows.filter(r => r.side === 'buy').length, sells: rows.filter(r => r.side === 'sell').length });
  }

  // ---- every KOL / smart wallet in one token: entry, holding, profit, full wallet worth in SOL ----
  if (path === '/api/token/wallets') {
    const mint = q.get('mint') || '';
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) return fail(req, 400, 'Not a valid token');
    const rows = (await DB.prepare(`SELECT t.wallet, COALESCE(sw.kind, uw.kind, 'smart') kind, sw.name, sw.handle, uw.name uname,
        SUM(CASE WHEN t.side = 'buy' THEN t.sol ELSE 0 END) bsol, SUM(CASE WHEN t.side = 'buy' THEN t.amt ELSE 0 END) bamt, SUM(CASE WHEN t.side = 'buy' AND t.amt > 0 THEN t.sol ELSE 0 END) bsolA,
        SUM(CASE WHEN t.side = 'sell' THEN t.sol ELSE 0 END) ssol, SUM(CASE WHEN t.side = 'sell' THEN t.amt ELSE 0 END) samt, SUM(CASE WHEN t.side = 'sell' THEN 1 ELSE 0 END) sn,
        MIN(CASE WHEN t.side = 'buy' THEN t.ts END) first
      FROM trades t LEFT JOIN site_wallets sw ON sw.wallet = t.wallet AND sw.hidden = 0 LEFT JOIN user_wallets uw ON uw.wallet = t.wallet AND uw.user_id = ?
      WHERE t.mint = ? AND t.ts > ? AND (sw.wallet IS NOT NULL OR uw.wallet IS NOT NULL)${scope} GROUP BY t.wallet HAVING bsol > 0 ORDER BY first ASC LIMIT 200`).bind(uid, mint, t - 48 * 3600).all()).results || [];
    const metas = await metaGet(env, [mint]), m = metas[mint] || {}, v = view(mint, m, 3600), px = await solPrice();
    const supply = v.price && v.mc ? v.mc / v.price : null;
    const list = rows.map(r => {
      const holding = r.bamt > 0 ? (r.bamt - r.samt) / r.bamt > 0.5 : r.sn === 0;
      const entry = supply && px.usd && r.bamt > 0 && r.bsolA > 0 ? Math.round((r.bsolA / r.bamt) * px.usd * supply) : null;
      const pnl = !holding && r.ssol > 0 ? (r.ssol / r.bsol - 1) * 100 : entry && v.mc ? (v.mc / entry - 1) * 100 : null;
      const left = Math.max(0, (r.bamt || 0) - (r.samt || 0)), nowSol = holding && left > 0 && v.price && px.usd ? Math.round(left * v.price / px.usd * 100) / 100 : null;
      return { w: r.wallet, kind: r.uname != null && !r.kind ? 'mine' : r.kind, name: r.name || r.uname || '', x: r.handle || '', sol: Math.round(r.bsol * 100) / 100, ts: r.first, holding, entry, pnl: pnl == null ? null : Math.round(pnl * 10) / 10,
        now: nowSol, got: !holding && r.ssol > 0 ? Math.round(r.ssol * 100) / 100 : null };
    });
    // full wallet worth (SOL + priced tokens) from Helius DAS, cached 30 min per wallet
    const want = list.map(x => x.w), worth = {};
    if (want.length) { const ph = want.map(() => '?').join(','); for (const r of (await DB.prepare(`SELECT wallet, sol, t FROM wallet_worth WHERE wallet IN (${ph})`).bind(...want).all()).results || []) worth[r.wallet] = r; }
    const stale = want.filter(w => !worth[w] || t - worth[w].t > 1800);
    const key = await getKey(env, 'helius'); let busy = false;
    if (key && stale.length && px.usd) { busy = true;
      const fetchW = async w => { const r2 = await rpc(env, key, 'getAssetsByOwner', { ownerAddress: w, page: 1, limit: 1000, displayOptions: { showFungible: true, showNativeBalance: true } });
        const nb = (r2 && r2.nativeBalance) || {}; let usd = 0;
        for (const it of (r2 && r2.items) || []) { const p2 = it && it.token_info && it.token_info.price_info; if (p2 && typeof p2.total_price === 'number' && isFinite(p2.total_price)) usd += p2.total_price; }
        const solAmt = (nb.lamports || 0) / 1e9 + usd / px.usd; await DB.prepare('INSERT INTO wallet_worth(wallet, sol, t) VALUES(?, ?, ?) ON CONFLICT(wallet) DO UPDATE SET sol = excluded.sol, t = excluded.t').bind(w, solAmt, now()).run(); return solAmt; };
      const T0 = Date.now(); let i = 0;
      for (; i < stale.length && Date.now() - T0 < 6000; i++) { try { worth[stale[i]] = { sol: await fetchW(stale[i]), t: now() }; } catch (e) {
          busy = false; if (Date.now() - (MEM.worthErr || 0) > 3600000) { MEM.worthErr = Date.now(); later(logEvent(env, 'warn', 'wallets', 'Wallet worth lookup failed: ' + String(e.message || e).slice(0, 160), 'Check the Helius key and plan (More → API keys)')); } break; }
        if (!globalThis.__FAST_TEST) await sleep(520); }
      const rest = stale.slice(i); if (rest.length) later((async () => { for (const w of rest.slice(0, 40)) { try { await fetchW(w); } catch (e) { return; } if (!globalThis.__FAST_TEST) await sleep(520); } })());
    }
    for (const x of list) x.worth = worth[x.w] ? Math.round(worth[x.w].sol * 10) / 10 : null;
    const vis = full ? list : list.slice(0, 3);
    const ok = list.filter(x => x.pnl != null), ws = list.filter(x => x.worth != null);
    return json(req, { ok: true, plan, wallets: vis, locked: list.length - vis.length, pending: busy && list.some(x => x.worth == null),
      sum: { n: list.length, kol: list.filter(x => x.kind === 'kol').length, smart: list.filter(x => x.kind === 'smart').length, sol: Math.round(list.reduce((a, x) => a + x.sol, 0) * 100) / 100,
        holding: list.filter(x => x.holding).length, pnl: ok.length ? Math.round(ok.reduce((a, x) => a + x.pnl, 0) / ok.length * 10) / 10 : null,
        worth: ws.length ? Math.round(ws.reduce((a, x) => a + x.worth, 0)) : null, avgWorth: ws.length ? Math.round(ws.reduce((a, x) => a + x.worth, 0) / ws.length) : null },
      token: { mint, sym: v.sym, name: v.name, img: v.img, mc: v.mc, created: v.created, lp: v.lp, stage: v.stage } });
  }

  // ---- token holders (Solana Tracker): top 100 with share, value, entry, PnL, hold time, and groups ----
  if (path === '/api/token/holders') {
    const mint = q.get('mint') || '';
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) return fail(req, 400, 'Not a valid token');
    let H = await cacheGet(env, 'h:' + mint, 180);
    if (!H) {
      const key = await getKey(env, 'stracker'); if (!key) return json(req, { ok: true, none: 'Holder data needs a Solana Tracker key' });
      const [ti, ho] = await Promise.all([stCall(env, key, '/tokens/' + mint), stCall(env, key, '/tokens/' + mint + '/holders')]);
      if (ho.s === 429 || ti.s === 429) return json(req, { ok: true, none: 'Solana Tracker is busy — try again in a few seconds' });
      const acc = ho.j ? (Array.isArray(ho.j.accounts) ? ho.j.accounts : Array.isArray(ho.j) ? ho.j : []) : [];
      if (!acc.length) return json(req, { ok: true, none: ho.s === 403 ? 'Holder data is not in your Solana Tracker plan' : 'No holder data for this token yet' });
      const T = ti.j || {}, tk = T.token || {}, r = T.risk || {}, pools = Array.isArray(T.pools) ? T.pools : [];
      const wOf = a => a && (a.wallet || a.address || a.owner);
      const set = o => new Set((o && Array.isArray(o.wallets) ? o.wallets : []).map(wOf).filter(Boolean));
      const top = acc.slice(0, 100).map(a => ({ w: wOf(a), pct: num(a.percentage, 0, 100), usd: a.value && typeof a.value.usd === 'number' ? a.value.usd : null, amt: typeof a.amount === 'number' ? a.amount : null })).filter(x => x.w);
      const ws = top.map(x => x.w);
      const [ps, sm, tt] = await Promise.all([stCall(env, key, '/v2/pnl/tokens/' + mint + '/positions/batch', { wallets: ws }), stCall(env, key, '/v2/pnl/wallets/batch', { wallets: ws }), stCall(env, key, '/top-traders/' + mint)]);
      const TT = tt.j ? (Array.isArray(tt.j) ? tt.j : tt.j.traders || tt.j.data || []) : [], nn = x => typeof x === 'number' && isFinite(x) ? x : null;
      // top traders = sold everything, biggest profit first
      const tops = TT.filter(x => x && x.wallet && !(nn(x.holding) > 0) && nn(x.total) > 0).sort((a, b) => b.total - a.total).slice(0, 50)
        .map(x => ({ w: x.wallet, inv: nn(x.total_invested), pnlUsd: nn(x.total), pnl: nn(x.total_invested) > 0 ? Math.round(x.total / x.total_invested * 1000) / 10 : null }));
      const pos = {}; for (const x of (ps.j && (ps.j.positions || ps.j.data)) || []) { const w = x && (x.wallet || x.owner); if (w) pos[w] = x; }
      const sum = {}; for (const x of (sm.j && (sm.j.wallets || sm.j.data)) || []) if (x && x.wallet) sum[x.wallet] = x;
      const creator = (tk.creation && tk.creation.creator) || tk.creator || T.creator || (pools.find(p => p && p.deployer) || {}).deployer || null;
      const poolIds = new Set(pools.flatMap(p => [p && p.poolId, p && p.curve, p && p.bondingCurve]).filter(Boolean));
      const sn = set(r.snipers), ins = set(r.insiders), bun = set(r.bundlers), T0 = now();
      const ms = x => typeof x === 'number' && x > 0 ? (x > 1e12 ? Math.floor(x / 1000) : x) : null;
      const rows = top.map(x => {
        const P = pos[x.w], S = sum[x.w], id = (S && S.identity) || (P && P.identity) || {}, cur = (P && P.current) || {}, tm = (P && P.timing) || {};
        const first = ms((S && S.summary && S.summary.timing || {}).firstTrade);
        const inv = P && typeof P.invested === 'number' ? P.invested : null, tot = P && P.pnl && typeof P.pnl.total === 'number' ? P.pnl.total : null;
        const tags = [];
        if (poolIds.has(x.w) || id.pool) tags.push('pool');
        if (creator && x.w === creator) tags.push('dev');
        if (bun.has(x.w)) tags.push('bundle'); if (sn.has(x.w)) tags.push('sniper'); if (ins.has(x.w)) tags.push('cluster');
        if (first && T0 - first < 7 * 86400) tags.push('fresh');
        return { w: x.w, pct: x.pct, usd: x.usd, tags, stKol: id.type === 'kol', name: id.name || '', x: (id.twitter || '').replace(/^@/, '').replace(/^https?:\/\/(x|twitter)\.com\//, ''),
          avg: typeof cur.avgCost === 'number' ? cur.avgCost : null, pnl: inv > 0 && tot != null ? Math.round(tot / inv * 1000) / 10 : null, since: ms(tm.firstBuy) || ms(tm.firstTrade),
          real: P && P.pnl && typeof P.pnl.realized === 'number' ? P.pnl.realized : null };
      });
      H = { total: typeof ho.j.total === 'number' ? ho.j.total : typeof T.holders === 'number' ? T.holders : null, top10: typeof r.top10 === 'number' ? r.top10 : null,
        dev: r.dev && typeof r.dev.percentage === 'number' ? r.dev.percentage : null, creator, price: (pools[0] && pools[0].price && pools[0].price.usd) || null, mc: (pools[0] && pools[0].marketCap && pools[0].marketCap.usd) || null,
        pnlOk: !!ps.j, ageOk: !!sm.j, rows, top: tops };
      await cachePut(env, 'h:' + mint, H);
    }
    // our labels (site KOL / smart + your own wallets) on top of Solana Tracker's
    const ws = H.rows.map(x => x.w), mine = {}, site = {};
    for (let i = 0; i < ws.length; i += 90) { const part = ws.slice(i, i + 90), ph = part.map(() => '?').join(',');
      for (const r2 of (await DB.prepare(`SELECT wallet, kind, name, handle FROM site_wallets WHERE hidden = 0 AND wallet IN (${ph})`).bind(...part).all()).results || []) site[r2.wallet] = r2;
      if (u) for (const r2 of (await DB.prepare(`SELECT wallet, kind, name FROM user_wallets WHERE user_id = ? AND wallet IN (${ph})`).bind(u.id, ...part).all()).results || []) mine[r2.wallet] = r2; }
    const metas = await metaGet(env, [mint]), v = view(mint, metas[mint] || {}, 3600);
    const mc = v.mc ?? H.mc, price = v.price ?? H.price, supply = mc && price ? mc / price : null, t2 = now();
    // suspicious = funded by the dev, or by the wallet that funded the dev
    const dev = H.creator, F0 = dev ? await funders(env, [dev], later) : { f: {} }, devF = dev && F0.f[dev] && F0.f[dev].funder && F0.f[dev].funder !== '-' ? F0.f[dev].funder : null;
    const FH = dev ? await funders(env, H.rows.filter(x => !x.tags.includes('pool') && x.w !== dev).map(x => x.w), later) : { f: {}, pending: false };
    const susp = w => { const f = FH.f[w] && FH.f[w].funder; return !!(f && f !== '-' && (f === dev || (devF && f === devF))); };
    const rows = H.rows.map(x => { const sw = follow ? site[x.w] : null, mw = mine[x.w];
      const kind = sw ? sw.kind : mw ? (mw.kind || 'smart') : x.stKol ? 'kol' : null;
      const tags = [...new Set([...(kind ? [kind] : []), ...x.tags, ...(susp(x.w) && !x.tags.includes('pool') && x.w !== dev ? ['suspicious'] : [])])];
      return { w: x.w, pct: x.pct, usd: x.usd, tags, tag: tags.includes('pool') ? 'pool' : tags[0] || null, name: (sw && sw.name) || (mw && mw.name) || x.name, x: (sw && sw.handle) || x.x,
        entry: x.avg && supply ? Math.round(x.avg * supply) : null, pnl: x.pnl, real: x.real ?? null, hold: x.since ? Math.max(0, t2 - x.since) : null, tracked: !!(sw || mw),
        funder: FH.f[x.w] && FH.f[x.w].funder && FH.f[x.w].funder !== '-' ? FH.f[x.w].funder : null };
    });
    const tlab = {}; const tws = (H.top || []).map(x => x.w);
    for (let i = 0; i < tws.length; i += 90) { const part = tws.slice(i, i + 90), ph = part.map(() => '?').join(',');
      if (follow) for (const r2 of (await DB.prepare(`SELECT wallet, kind, name, handle FROM site_wallets WHERE hidden = 0 AND wallet IN (${ph})`).bind(...part).all()).results || []) tlab[r2.wallet] = r2;
      if (u) for (const r2 of (await DB.prepare(`SELECT wallet, kind, name FROM user_wallets WHERE user_id = ? AND wallet IN (${ph})`).bind(u.id, ...part).all()).results || []) if (!tlab[r2.wallet]) tlab[r2.wallet] = r2; }
    const top = (H.top || []).map(x => ({ ...x, tags: ['top', ...(tlab[x.w] ? [tlab[x.w].kind || 'smart'] : [])], tag: 'top', name: tlab[x.w] ? tlab[x.w].name || '' : '', x: tlab[x.w] ? tlab[x.w].handle || '' : '', tracked: !!tlab[x.w] }));
    const cnt = k => rows.filter(x => x.tags.includes(k)).length;
    return json(req, { ok: true, plan, total: H.total, top10: H.top10, dev: H.dev, creator: H.creator, devFunder: devF, pnlOk: H.pnlOk, ageOk: H.ageOk, pending: !!FH.pending,
      fresh: H.ageOk ? cnt('fresh') : null, groups: { kol: cnt('kol'), smart: cnt('smart'), bundle: cnt('bundle'), cluster: cnt('cluster'), top: top.length, suspicious: cnt('suspicious'), sniper: cnt('sniper'), fresh: cnt('fresh'), dev: cnt('dev') }, rows, top });
  }
  // ---- every trader of this token (Solana Tracker top traders): invested, profit, still holding ----
  if (path === '/api/token/traders') {
    const mint = q.get('mint') || '';
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) return fail(req, 400, 'Not a valid token');
    let L = await cacheGet(env, 'tt:' + mint, 180);
    if (!L) { const key = await getKey(env, 'stracker'); if (!key) return json(req, { ok: true, none: 'Trader data needs a Solana Tracker key', traders: [] });
      const r = await stCall(env, key, '/top-traders/' + mint); if (r.s === 429) return json(req, { ok: true, none: 'Solana Tracker is busy — try again in a few seconds', traders: [] });
      const A = r.j ? (Array.isArray(r.j) ? r.j : r.j.traders || r.j.data || []) : [];
      const n = x => typeof x === 'number' && isFinite(x) ? x : null;
      L = A.slice(0, 100).map(x => x && x.wallet ? { w: x.wallet, inv: n(x.total_invested), pnl: n(x.total), real: n(x.realized), unreal: n(x.unrealized), holding: n(x.holding) || 0 } : null).filter(Boolean);
      if (r.j) await cachePut(env, 'tt:' + mint, L); }
    const ws = L.map(x => x.w), lab = {};
    for (let i = 0; i < ws.length; i += 90) { const part = ws.slice(i, i + 90), ph = part.map(() => '?').join(',');
      if (follow) for (const r2 of (await DB.prepare(`SELECT wallet, kind, name, handle FROM site_wallets WHERE hidden = 0 AND wallet IN (${ph})`).bind(...part).all()).results || []) lab[r2.wallet] = r2;
      if (u) for (const r2 of (await DB.prepare(`SELECT wallet, kind, name FROM user_wallets WHERE user_id = ? AND wallet IN (${ph})`).bind(u.id, ...part).all()).results || []) if (!lab[r2.wallet]) lab[r2.wallet] = r2; }
    return json(req, { ok: true, plan, traders: L.map(x => ({ ...x, pct: x.inv > 0 && x.pnl != null ? Math.round(x.pnl / x.inv * 1000) / 10 : null, kind: lab[x.w] ? lab[x.w].kind || 'smart' : null, name: lab[x.w] ? lab[x.w].name || '' : '', x: lab[x.w] ? lab[x.w].handle || '' : '' })) });
  }
  // ---- Dev tab: the creator, who funded them, every token they made (migrated or not, market cap, ATH) ----
  if (path === '/api/token/dev') {
    const mint = q.get('mint') || '';
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) return fail(req, 400, 'Not a valid token');
    const key = await getKey(env, 'stracker'), H = await cacheGet(env, 'h:' + mint, 86400);
    let dev = H && H.creator, hold = H ? H.dev : null;
    if (!dev && key) { let T = await cacheGet(env, 'ti:' + mint, 3600); if (!T) { const r = await stCall(env, key, '/tokens/' + mint); const tk = (r.j && r.j.token) || {};
        T = { creator: (tk.creation && tk.creation.creator) || tk.creator || null, dev: r.j && r.j.risk && r.j.risk.dev && typeof r.j.risk.dev.percentage === 'number' ? r.j.risk.dev.percentage : null }; if (r.j) await cachePut(env, 'ti:' + mint, T); }
      dev = T.creator; hold = T.dev; }
    if (!dev) return json(req, { ok: true, dev: null, none: key ? 'No creator found for this token' : 'Dev data needs a Solana Tracker key' });
    let D = await cacheGet(env, 'dv:' + dev, 1800);
    if (!D && key) { const r = await stCall(env, key, '/deployer/' + dev + '?limit=250'); const L = r.j ? (Array.isArray(r.j) ? r.j : r.j.data || r.j.tokens || []) : [];
      const sec = x => typeof x === 'number' ? (x > 1e12 ? Math.floor(x / 1000) : x) : typeof x === 'string' && Date.parse(x) ? Math.floor(Date.parse(x) / 1000) : null, n = x => typeof x === 'number' && isFinite(x) ? x : null;
      const toks = L.map(x => { const t0 = x && (x.token || x); return t0 && (t0.mint || t0.address) ? { mint: t0.mint || t0.address, sym: t0.symbol || '', name: t0.name || '', img: t0.image || null,
        mc: n(x.marketCapUsd ?? t0.marketCapUsd ?? x.marketCap ?? (x.marketCap && x.marketCap.usd)), mig: /graduat|migrat|complete/i.test(String(x.status || t0.status || '')), created: sec(x.createdAt ?? t0.createdAt) } : null; }).filter(Boolean);
      D = { total: r.j && typeof r.j.total === 'number' ? r.j.total : toks.length, migrated: toks.filter(x => x.mig).length, tokens: toks.slice(0, 250), ok: r.s === 200 };
      // ATH market cap (1 call each) for up to 20: migrated first, then biggest
      for (const x of D.tokens.slice().sort((a, b) => (b.mig - a.mig) || ((b.mc || 0) - (a.mc || 0))).slice(0, 20)) {
        let A = await cacheGet(env, 'ath:' + x.mint, 21600);
        if (!A) { const ra = await stCall(env, key, '/tokens/' + x.mint + '/ath'); A = { v: ra.j && typeof ra.j.highest_market_cap === 'number' ? ra.j.highest_market_cap : null }; if (ra.j) await cachePut(env, 'ath:' + x.mint, A); }
        x.ath = A.v; }
      if (D.ok) await cachePut(env, 'dv:' + dev, D); }
    const F = await funders(env, [dev], later), fd = F.f[dev] || null;
    const sw = await DB.prepare('SELECT kind, name, handle FROM site_wallets WHERE wallet = ? AND hidden = 0').bind(dev).first();
    const mw = u ? await DB.prepare('SELECT kind, name FROM user_wallets WHERE user_id = ? AND wallet = ?').bind(u.id, dev).first() : null;
    const used = u ? (await DB.prepare('SELECT COUNT(*) n FROM user_wallets WHERE user_id = ?').bind(u.id).first()).n : 0;
    const L = D ? D.tokens.map(x => ({ ...x, ath: x.ath ?? null, down: x.ath && x.mc != null && x.ath > 0 ? Math.round((x.mc / x.ath - 1) * 1000) / 10 : null, self: x.mint === mint })) : [];
    const athL = L.map(x => x.ath).filter(x => x != null);
    return json(req, { ok: true, plan, dev, hold, total: D ? D.total : null, migrated: D ? D.migrated : null, bestAth: athL.length ? Math.max(...athL) : null, tokens: L,
      funder: fd && fd.funder && fd.funder !== '-' ? { w: fd.funder, sol: fd.sol, ts: fd.ts } : null, funderOld: !!(fd && fd.funder === '-'), pending: !!F.pending,
      site: sw || null, mine: mw || null, owner: !!(u && isOwner(u, s)), used, limit: walletLimit(s, full), devTrack: !!rulesOf(s).dev.users.on });
  }
  // ---- one holder: position in this token, hold time, total worth, win rate 1d / 7d / 30d ----
  if (path === '/api/holder') {
    const w = q.get('wallet') || '', mint = q.get('mint') || '';
    if (!isWallet(w)) return fail(req, 400, 'Not a valid wallet');
    if (mint && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) return fail(req, 400, 'Not a valid token');
    const key = await getKey(env, 'stracker'), t2 = now();
    const ms = x => typeof x === 'number' && x > 0 ? (x > 1e12 ? Math.floor(x / 1000) : x) : null;
    let W = await cacheGet(env, 'w:' + w, 600);
    if (!W && key) { const r = await stCall(env, key, '/v2/pnl/wallets/' + w + '/positions?period=30d&limit=200&sort=last_trade');
      const L = r.j ? r.j.positions || r.j.data || [] : [];
      W = { ok: !!r.j, id: r.j && r.j.identity ? { name: r.j.identity.name || '', x: String(r.j.identity.twitter || '').replace(/^@/, ''), type: r.j.identity.type || '' } : null,
        closed: L.filter(p => p && p.counts && p.counts.sells > 0).map(p => ({ t: ms(p.timing && (p.timing.lastSell || p.timing.lastTrade)), win: p.pnl && p.pnl.realized > 0 })) };
      if (W.ok) await cachePut(env, 'w:' + w, W); }
    let P = null;
    if (mint && key) { P = await cacheGet(env, 'p:' + w + ':' + mint, 120);
      if (!P) { const r = await stCall(env, key, '/v2/pnl/wallets/' + w + '/tokens/' + mint); const x = r.j && (r.j.position || r.j);
        P = x && (x.pnl || x.current) ? { inv: x.invested ?? null, real: x.pnl ? x.pnl.realized ?? null : null, unreal: x.pnl ? x.pnl.unrealized ?? null : null, total: x.pnl ? x.pnl.total ?? null : null,
          val: x.current ? x.current.value ?? null : null, avg: x.current ? x.current.avgCost ?? null : null, bal: x.current ? x.current.balance ?? null : null,
          first: ms(x.timing && (x.timing.firstBuy || x.timing.firstTrade)), buys: x.counts ? x.counts.buys ?? null : null, sells: x.counts ? x.counts.sells ?? null : null } : { none: true };
        await cachePut(env, 'p:' + w + ':' + mint, P); } }
    const win = d => { if (!W || !W.ok) return null; const L = W.closed.filter(c => c.t && t2 - c.t <= d * 86400); return { n: L.length, rate: L.length ? Math.round(100 * L.filter(c => c.win).length / L.length) : null }; };
    const px = await solPrice(); let worth = await DB.prepare('SELECT sol, t FROM wallet_worth WHERE wallet = ?').bind(w).first();
    if ((!worth || t2 - worth.t > 1800) && px.usd) { const hk = await getKey(env, 'helius'); if (hk) { try { worth = { sol: await walletWorth(env, hk, w, px), t: t2 }; } catch (e) { } } }
    let entry = null; if (P && P.avg) { const metas = await metaGet(env, [mint]), v = view(mint, metas[mint] || {}, 3600), Hc = await cacheGet(env, 'h:' + mint, 86400) || {};
      const mc = v.mc ?? Hc.mc, pr = v.price ?? Hc.price; if (mc && pr) entry = Math.round(P.avg * mc / pr); }
    const sw = await DB.prepare('SELECT kind, name, handle FROM site_wallets WHERE wallet = ? AND hidden = 0').bind(w).first();
    const mw = u ? await DB.prepare('SELECT kind, name FROM user_wallets WHERE user_id = ? AND wallet = ?').bind(u.id, w).first() : null;
    const used = u ? (await DB.prepare('SELECT COUNT(*) n FROM user_wallets WHERE user_id = ?').bind(u.id).first()).n : 0;
    return json(req, { ok: true, plan, wallet: w, id: W && W.id, site: sw || null, mine: mw || null, owner: !!(u && isOwner(u, s)), used, limit: walletLimit(s, full),
      pos: P && !P.none ? { ...P, entry, pnlPct: P.inv > 0 && P.total != null ? Math.round(P.total / P.inv * 1000) / 10 : null, hold: P.first ? t2 - P.first : null } : null,
      worth: worth ? Math.round(worth.sol * 10) / 10 : null, win: { d1: win(1), d7: win(7), d30: win(30) }, noKey: !key });
  }
  // ---- track a wallet: owner → main list (everyone sees it), others → their own list (Free 5, paid unlimited) ----
  if (path === '/api/track' && req.method === 'POST') {
    if (!u) return fail(req, 401, 'Sign in to track wallets');
    if (!isWallet(b.wallet)) return fail(req, 400, 'Not a valid wallet');
    const kind = ['kol', 'dev'].includes(b.kind) ? b.kind : 'smart', name = String(b.name || '').trim().slice(0, 40), handle = String(b.handle || '').replace(/^@/, '').trim().slice(0, 30);
    if (kind === 'dev' && !isOwner(u, s) && !rulesOf(s).dev.users.on) return fail(req, 403, 'Dev tracking is switched off for now');
    if (isOwner(u, s)) {
      await DB.prepare(`INSERT INTO site_wallets(wallet, name, handle, kind, source, hidden, added) VALUES(?, ?, ?, ?, 'holders', 0, ?) ON CONFLICT(wallet) DO UPDATE SET kind = excluded.kind, hidden = 0,
        name = CASE WHEN excluded.name <> '' THEN excluded.name ELSE site_wallets.name END, handle = CASE WHEN excluded.handle <> '' THEN excluded.handle ELSE site_wallets.handle END`).bind(b.wallet, name, handle, kind, t).run();
      await logEvent(env, 'info', 'wallets', `Wallet ${short4(b.wallet)} added as ${kind === 'kol' ? 'KOL' : kind === 'dev' ? 'dev' : 'smart'}${name ? ' (' + name + ')' : ''} from a token`);
      if (MEM.base) MEM.base.clear(); hookLater(env, s, later);
      return json(req, { ok: true, where: 'site', kind });
    }
    const lim = walletLimit(s, full), have = await DB.prepare('SELECT 1 FROM user_wallets WHERE user_id = ? AND wallet = ?').bind(u.id, b.wallet).first();
    if (!have) { const n = (await DB.prepare('SELECT COUNT(*) n FROM user_wallets WHERE user_id = ?').bind(u.id).first()).n;
      if (lim != null && n >= lim) return json(req, { ok: false, full: true, limit: lim, error: `Free tracks up to ${lim} wallets — get a plan for unlimited` }, 403); }
    await DB.prepare(`INSERT INTO user_wallets(user_id, wallet, name, handle, kind, added) VALUES(?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, wallet) DO UPDATE SET kind = excluded.kind,
      name = CASE WHEN excluded.name <> '' THEN excluded.name ELSE user_wallets.name END`).bind(u.id, b.wallet, name, handle, kind, t).run();
    if (!have) hookLater(env, s, later);
    return json(req, { ok: true, where: 'mine', kind });
  }

  // ---- saved filters (kept on the account) ----
  if (path === '/api/prefs') {
    if (!u) return fail(req, 401, 'Sign in to save filters');
    if (req.method === 'POST') { const v = JSON.stringify(b && b.prefs || {}); if (v.length > 4000) return fail(req, 400, 'Too much to save'); await DB.prepare('UPDATE users SET prefs = ? WHERE id = ?').bind(v, u.id).run(); return json(req, { ok: true }); }
    let p = {}; try { p = JSON.parse(u.prefs || '{}'); } catch (e) { }
    return json(req, { ok: true, prefs: p });
  }
  // ---- the user's own wallets ----
  if (!u) return fail(req, 401, 'Sign in to add your own wallets');
  const limit = walletLimit(s, full) ?? Infinity;
  if (path === '/api/wallets' && req.method === 'GET') {
    const rows = (await DB.prepare('SELECT wallet, name, handle, kind, added FROM user_wallets WHERE user_id = ? ORDER BY added DESC').bind(u.id).all()).results || [];
    return json(req, { ok: true, plan, limit: limit === Infinity ? null : limit, used: rows.length, follow: follow ? 1 : 0, wallets: rows });
  }
  if (path === '/api/wallets/add' && req.method === 'POST') {
    const { list, bad } = parseWallets(b.text);
    const have = new Set(((await DB.prepare('SELECT wallet FROM user_wallets WHERE user_id = ?').bind(u.id).all()).results || []).map(r => r.wallet));
    const fresh = list.filter(x => !have.has(x.wallet)), room = Math.max(0, limit - have.size), take = fresh.slice(0, room);
    const res = { add: take.length, dup: list.length - fresh.length, bad, over: fresh.length - take.length, limit: limit === Infinity ? null : limit, used: have.size + take.length };
    if (b.dry) return json(req, { ok: true, preview: res });
    for (let i = 0; i < take.length; i += 50)
      await DB.batch(take.slice(i, i + 50).map(x => DB.prepare('INSERT OR IGNORE INTO user_wallets(user_id, wallet, name, handle, kind, added) VALUES(?, ?, ?, ?, ?, ?)').bind(u.id, x.wallet, x.name, x.handle, x.kind, t)));
    if (take.length) hookLater(env, s, later);
    return json(req, { ok: true, result: res });
  }
  if (path === '/api/wallets/delete' && req.method === 'POST') {
    const ws = (Array.isArray(b.wallets) ? b.wallets : []).filter(isWallet).slice(0, 5000); let n = 0;
    for (let i = 0; i < ws.length; i += 90) { const r = await DB.prepare(`DELETE FROM user_wallets WHERE user_id = ? AND wallet IN (${ws.slice(i, i + 90).map(() => '?').join(',')})`).bind(u.id, ...ws.slice(i, i + 90)).run(); n += r.meta ? r.meta.changes : 0; }
    if (n) hookLater(env, s, later);
    return json(req, { ok: true, deleted: n });
  }
  if (path === '/api/wallets/edit' && req.method === 'POST') {
    if (!isWallet(b.wallet)) return fail(req, 400, 'Not a valid wallet');
    await DB.prepare('UPDATE user_wallets SET name = ?, handle = ? WHERE user_id = ? AND wallet = ?').bind(String(b.name || '').slice(0, 40), String(b.handle || '').replace(/^@/, '').slice(0, 30), u.id, b.wallet).run();
    return json(req, { ok: true });
  }
  if (path === '/api/wallets/follow' && req.method === 'POST') {
    await DB.prepare('UPDATE users SET follow = ? WHERE id = ?').bind(b.on ? 1 : 0, u.id).run();
    return json(req, { ok: true });
  }
  return fail(req, 404, 'Not found');
}

// ---------- plan payments (SOL) ----------
const PAY_HOLD = 20 * 60;           // a Founder seat is held 20 minutes for someone who started paying
const PAY_GIVEUP = 48 * 3600;       // stop looking for a payment after 48 hours
// start of "today" for money totals: the owner's phone sends its time-zone offset (minutes, like getTimezoneOffset)
const dayStart = (t, tz) => { const off = -Math.max(-840, Math.min(840, Number(tz) || 0)) * 60; return t - ((t + off) % 86400 + 86400) % 86400; };
async function rpc(env, key, method, params) {
  const r = await fetch('https://mainnet.helius-rpc.com/?api-key=' + encodeURIComponent(key), { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  await bump(env, 'call_helius');
  const j = r.ok ? await r.json().catch(() => null) : null;
  if (!j || j.error) throw new Error('Helius ' + method + ': ' + (j && j.error ? j.error.message : 'answered ' + r.status));
  return j.result;
}
const lam = sol => Math.round(Number(sol) * 1e9);
const solOf = l => Math.round(l) / 1e9;
function payOut(p, extra) {
  const label = 'Scan Holders', msg = `Scan Holders · ${PLANS[p.plan] ? PLANS[p.plan].name : p.plan}`;
  return { ref: p.ref, plan: p.plan, planName: PLANS[p.plan] ? PLANS[p.plan].name : p.plan, sol: solOf(p.lamports), lamports: p.lamports, recipient: p.recipient,
    status: p.status, created: p.created, paidAt: p.paid_at, sig: p.sig || '', until: p.until_after || 0, note: p.note || '',
    url: `solana:${p.recipient}?amount=${solOf(p.lamports)}&reference=${p.ref}&label=${encodeURIComponent(label)}&message=${encodeURIComponent(msg)}`, ...(extra || {}) };
}
const whoOf = u => !u ? 'unknown user' : u.email ? u.email.replace(/(.{3}).*@/, '$1…@') : u.wallet ? short4(u.wallet) : '#' + u.id;

// look on chain for a transfer carrying this payment's reference key
async function checkPayment(env, p, key) {
  const DB = env.DB;
  if (p.status !== 'pending') return p;
  await DB.prepare('UPDATE payments SET checked = ? WHERE id = ?').bind(now(), p.id).run();
  const sigs = await rpc(env, key, 'getSignaturesForAddress', [p.ref, { limit: 20, commitment: 'confirmed' }]) || [];
  for (const x of sigs.slice().reverse()) {   // oldest first
    if (!x || !x.signature || x.err) continue;
    if (x.confirmationStatus && !['confirmed', 'finalized'].includes(x.confirmationStatus)) continue;
    if (await DB.prepare('SELECT 1 FROM payments WHERE sig = ?').bind(x.signature).first()) continue;   // signature already used
    const tx = await rpc(env, key, 'getTransaction', [x.signature, { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 }]);
    if (!tx || !tx.meta || tx.meta.err || !tx.transaction) continue;
    const m = tx.transaction.message || {};
    const keys = (m.accountKeys || []).map(k => typeof k === 'string' ? k : k && k.pubkey);
    if (!keys.includes(p.ref)) continue;
    const ins = [...(m.instructions || []), ...((tx.meta.innerInstructions || []).flatMap(i => i.instructions || []))];
    let got = 0, payer = '';
    for (const i of ins) {
      const pi = i && i.parsed;
      if (i && i.program === 'system' && pi && (pi.type === 'transfer' || pi.type === 'transferWithSeed') && pi.info && pi.info.destination === p.recipient) {
        got += Number(pi.info.lamports) || 0; payer = payer || pi.info.source || '';
      }
    }
    if (!got) continue;   // not a payment to the payment wallet
    const ts = tx.blockTime || now();
    if (got !== p.lamports) {
      // wrong or partial amount: never accepted — kept for a refund by hand
      try {
        await DB.prepare(`INSERT INTO payments(ref, user_id, plan, sol, lamports, recipient, status, sig, payer, got, created, paid_at, checked, note)
          VALUES(?, ?, ?, ?, ?, ?, 'review', ?, ?, ?, ?, ?, ?, ?)`).bind('x' + x.signature.slice(0, 43), p.user_id, p.plan, p.sol, p.lamports, p.recipient, x.signature, payer, got, now(), ts, now(),
          `Sent ${solOf(got)} SOL instead of ${solOf(p.lamports)} SOL`).run();
        const u = await DB.prepare('SELECT * FROM users WHERE id = ?').bind(p.user_id).first();
        await logEvent(env, 'warn', 'payments', `Wrong amount from ${whoOf(u)}: ${solOf(got)} SOL for ${PLANS[p.plan].name} (${solOf(p.lamports)} SOL)`, 'Money → Needs refund');
      } catch (e) { /* already recorded */ }
      continue;
    }
    return await activate(env, p, x.signature, payer, got, ts);
  }
  return p;
}
async function activate(env, p, sig, payer, got, ts) {
  const DB = env.DB, s = await getSettings(env), px = await solPrice(), t = now();
  try {
    const c = await DB.prepare("UPDATE payments SET status = 'paid', sig = ?, payer = ?, got = ?, paid_at = ?, usd = ? WHERE id = ? AND status = 'pending'")
      .bind(sig, payer, got, ts, px.usd || 0, p.id).run();
    if (!c.meta || !c.meta.changes) return await DB.prepare('SELECT * FROM payments WHERE id = ?').bind(p.id).first();   // someone else handled it
  } catch (e) { return p; }   // signature used by another payment
  const u = await DB.prepare('SELECT * FROM users WHERE id = ?').bind(p.user_id).first();
  const before = u && planActive(u) ? (u.plan === 'lifetime' ? -1 : u.plan_until) : 0;
  let ok = false, note = '';
  if (!u) note = 'User not found';
  else if (u.plan === 'lifetime') note = 'Already had Founder lifetime';
  else if (p.plan === 'lifetime') {
    // one statement = no overselling, even if two people pay in the same second
    const r = await DB.prepare("UPDATE users SET plan = 'lifetime', plan_until = 0 WHERE id = ? AND plan != 'lifetime' AND (SELECT COUNT(*) FROM users WHERE plan = 'lifetime') < ?")
      .bind(u.id, Number(s.founder_max) || 0).run();
    ok = !!(r.meta && r.meta.changes); if (!ok) note = 'Founder seats were full';
  } else {
    // renewing adds the days on top of the time that is left
    const r = await DB.prepare(`UPDATE users SET plan = ?, plan_until = (CASE WHEN plan NOT IN ('free', 'lifetime') AND plan_until > ? THEN plan_until ELSE ? END) + ? WHERE id = ? AND plan != 'lifetime'`)
      .bind(p.plan, t, t, PLANS[p.plan].days * 86400, u.id).run();
    ok = !!(r.meta && r.meta.changes); if (!ok) note = 'Could not update the plan';
  }
  const u2 = u ? await DB.prepare('SELECT * FROM users WHERE id = ?').bind(u.id).first() : null;
  if (ok) {
    await DB.prepare('UPDATE payments SET until_before = ?, until_after = ? WHERE id = ?').bind(before, u2.plan === 'lifetime' ? -1 : u2.plan_until, p.id).run();
    await logEvent(env, 'info', 'payments', `Payment ${solOf(got)} SOL · ${PLANS[p.plan].name} · ${whoOf(u)}`);
    await bump(env, 'payments');
  } else {
    await DB.prepare("UPDATE payments SET status = 'review', note = ? WHERE id = ?").bind(note, p.id).run();
    await logEvent(env, 'warn', 'payments', `Payment from ${whoOf(u)} needs a refund: ${note}`, 'Money → Needs refund');
  }
  return await DB.prepare('SELECT * FROM payments WHERE id = ?').bind(p.id).first();
}
// called by the cron and when the owner opens Money: new requests every run, older ones every 30 minutes
async function recheckPending(env, max) {
  const DB = env.DB, t = now();
  await DB.prepare("UPDATE payments SET status = 'expired' WHERE status = 'pending' AND created < ?").bind(t - PAY_GIVEUP).run();
  const rows = (await DB.prepare(`SELECT * FROM payments WHERE status = 'pending' AND ((created > ? AND checked < ?) OR checked < ?) ORDER BY created DESC LIMIT ?`)
    .bind(t - 3600, t - 120, t - 1800, max).all()).results || [];
  if (!rows.length) return 0;
  const key = await getKey(env, 'helius'); if (!key) return 0;
  let n = 0;
  for (const p of rows) { try { const r = await checkPayment(env, p, key); if (r && r.status === 'paid') n++; } catch (e) { break; } }   // Helius trouble → try next run
  return n;
}

async function payApi(req, env, path, later) {
  const DB = env.DB, t = now(), b = req.method === 'POST' ? await body(req) : {};
  const s = await getSettings(env), se = await sessionFromRequest(req, env), u = se ? se.user : null;

  // 1) start a payment → one-time reference key
  if (path === '/api/pay/start' && req.method === 'POST') {
    if (!u) return fail(req, 401, 'Sign in first so the plan goes to your account');
    if (s.payments !== '1') return fail(req, 403, 'Payments are not open yet');
    const plan = String(b.plan || '');
    if (!PLANS[plan]) return fail(req, 400, 'Pick a plan');
    const prices = JSON.parse(s.prices), lamports = lam(prices[plan]);
    if (!(lamports > 0)) return fail(req, 400, 'This plan has no price yet');
    if (!isWallet(s.pay_wallet)) return fail(req, 503, 'Payments are paused for a moment — try again later');
    if (!(await getKey(env, 'helius'))) { await logEvent(env, 'error', 'payments', 'Someone tried to pay but the Helius key is missing', 'More → API keys → add Helius'); return fail(req, 503, 'Payments are paused for a moment — try again later'); }
    if (u.plan === 'lifetime') return fail(req, 400, 'You already have Founder lifetime');
    if (u.wallet && u.wallet === s.pay_wallet) return fail(req, 400, 'This is the payment wallet itself — sign in with another account to test');
    const open = await DB.prepare("SELECT * FROM payments WHERE user_id = ? AND plan = ? AND lamports = ? AND recipient = ? AND status = 'pending' AND created > ? ORDER BY id DESC LIMIT 1")
      .bind(u.id, plan, lamports, s.pay_wallet, t - PAY_HOLD).first();
    if (open) return json(req, { ok: true, payment: payOut(open, { usd: (await solPrice()).usd }) });
    if (plan === 'lifetime') {
      if (s.founder !== '1') return fail(req, 400, 'The Founder plan is closed');
      const r = await DB.batch([DB.prepare("SELECT COUNT(*) n FROM users WHERE plan = 'lifetime'"),
        DB.prepare("SELECT COUNT(DISTINCT user_id) n FROM payments WHERE plan = 'lifetime' AND status = 'pending' AND created > ? AND user_id != ?").bind(t - PAY_HOLD, u.id)]);
      const sold = r[0].results[0].n, held = r[1].results[0].n, max = Number(s.founder_max) || 0;
      if (sold >= max) return fail(req, 400, 'All Founder seats are taken');
      if (sold + held >= max) return fail(req, 400, 'The last Founder seats are being paid for right now — try again in 20 minutes');
    }
    const recent = await DB.prepare('SELECT COUNT(*) n FROM payments WHERE user_id = ? AND created > ?').bind(u.id, t - 3600).first();
    if (recent && recent.n >= 12) return fail(req, 429, 'Too many payment requests — wait a few minutes');
    const rb = new Uint8Array(32); crypto.getRandomValues(rb);
    const ref = b58encode(rb);
    await DB.prepare('INSERT INTO payments(ref, user_id, plan, sol, lamports, recipient, created) VALUES(?, ?, ?, ?, ?, ?, ?)').bind(ref, u.id, plan, solOf(lamports), lamports, s.pay_wallet, t).run();
    const p = await DB.prepare('SELECT * FROM payments WHERE ref = ?').bind(ref).first();
    return json(req, { ok: true, payment: payOut(p, { usd: (await solPrice()).usd }) });
  }

  // the reference key works like a ticket: it only lets someone pay for that plan, so these two need no sign-in
  // (that way a Google user can open Phantom just to pay)
  const ref = String(b.ref || '');
  const row = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(ref) ? await DB.prepare('SELECT * FROM payments WHERE ref = ?').bind(ref).first() : null;

  // 2) details for the wallet, with a fresh blockhash
  if (path === '/api/pay/intent' && req.method === 'POST') {
    if (!row) return fail(req, 404, 'This payment link is not valid');
    if (row.status !== 'pending') return json(req, { ok: true, payment: payOut(row) });
    if (row.created < t - PAY_GIVEUP) return fail(req, 400, 'This payment link expired — start again in the app');
    const key = await getKey(env, 'helius'); if (!key) return fail(req, 503, 'Payments are paused for a moment — try again later');
    const bh = await rpc(env, key, 'getLatestBlockhash', [{ commitment: 'confirmed' }]);
    const owner = await DB.prepare('SELECT wallet, email FROM users WHERE id = ?').bind(row.user_id).first();
    return json(req, { ok: true, payment: payOut(row, { blockhash: bh && bh.value ? bh.value.blockhash : '', account: owner ? (owner.email ? owner.email.replace(/(.{3}).*@/, '$1…@') : short4(owner.wallet || '')) : '' }) });
  }

  // 3) has it arrived?
  if (path === '/api/pay/check' && req.method === 'POST') {
    const key = await getKey(env, 'helius');
    if (row) {
      let p = row;
      if (p.status === 'pending' && key && t - p.checked >= 3) { try { p = await checkPayment(env, p, key); } catch (e) { /* answer with what we know */ } }
      const mine = u && u.id === p.user_id;
      const fresh = mine ? await DB.prepare('SELECT * FROM users WHERE id = ?').bind(u.id).first() : null;
      return json(req, { ok: true, payment: payOut(p), user: fresh ? publicUser(fresh, s) : undefined });
    }
    if (!u) return fail(req, 404, 'This payment is not valid');
    const rows = (await DB.prepare("SELECT * FROM payments WHERE user_id = ? AND status = 'pending' AND created > ? ORDER BY id DESC LIMIT 5").bind(u.id, t - PAY_GIVEUP).all()).results || [];
    const out = [];
    for (let p of rows) { if (key && t - p.checked >= 3) { try { p = await checkPayment(env, p, key); } catch (e) { } } out.push(payOut(p)); }
    const fresh = await DB.prepare('SELECT * FROM users WHERE id = ?').bind(u.id).first();
    return json(req, { ok: true, payments: out, user: publicUser(fresh, s) });
  }

  // 4) my receipts
  if (path === '/api/pay/mine' && req.method === 'GET') {
    if (!u) return fail(req, 401, 'Not signed in');
    const rows = (await DB.prepare("SELECT * FROM payments WHERE user_id = ? AND status IN ('paid', 'review', 'refunded') ORDER BY COALESCE(NULLIF(paid_at, 0), created) DESC LIMIT 20").bind(u.id).all()).results || [];
    return json(req, { ok: true, payments: rows.map(p => payOut(p, { got: solOf(p.got) })) });
  }
  return fail(req, 404, 'Not found');
}

// ---------- key tests ----------
async function testKey(name, value) {
  try {
    let r;
    if (name === 'helius') {
      r = await fetch('https://mainnet.helius-rpc.com/?api-key=' + encodeURIComponent(value), { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getHealth' }) });
      if (r.ok) { const j = await r.json(); if (j.result === 'ok') return { status: 'ok', note: 'Working' }; }
    } else if (name === 'stracker') {
      r = await fetch('https://data.solanatracker.io/price?token=' + SOL_MINT, { headers: { 'x-api-key': value } });
      if (r.ok) return { status: 'ok', note: 'Working' };
    } else if (name === 'birdeye') {
      r = await fetch('https://public-api.birdeye.so/defi/price?address=' + SOL_MINT, { headers: { 'X-API-KEY': value, 'x-chain': 'solana' } });
      if (r.ok) return { status: 'ok', note: 'Working' };
    } else return { status: 'error', note: 'Unknown key' };
    if (r.status === 401 || r.status === 403) return { status: 'error', note: 'Key rejected — check it was copied fully' };
    if (r.status === 429) return { status: 'warn', note: 'Limit reached — wait or upgrade the plan' };
    return { status: 'error', note: 'Answered ' + r.status };
  } catch (e) { return { status: 'error', note: 'Could not reach ' + KEY_NAMES[name] }; }
}
async function getKey(env, name) { const r = await env.DB.prepare('SELECT value FROM apikeys WHERE name = ?').bind(name).first(); return r ? r.value : ''; }
const mask = v => v ? '••••' + v.slice(-4) : '';

// parse "wallet name @handle" lines
function parseWallets(text) {
  const out = [], seen = new Set(); let bad = 0;
  for (const line of String(text || '').split(/\r?\n/)) {
    const parts = line.trim().split(/[\s,;|]+/).filter(Boolean);
    if (!parts.length) continue;
    const w = parts.find(isWallet);
    if (!w) { bad++; continue; }
    if (seen.has(w)) continue;
    seen.add(w);
    const rest = parts.filter(p => p !== w);
    const h = rest.find(p => /^@\w{1,30}$/.test(p));
    const name = rest.filter(p => p !== h && !/^(kol|smart|dev)$/i.test(p)).join(' ').slice(0, 40);
    const forced = rest.find(p => /^(kol|smart|dev)$/i.test(p));
    out.push({ wallet: w, name, handle: h ? h.slice(1) : '', kind: forced ? forced.toLowerCase() : (h ? 'kol' : 'smart') });
  }
  return { list: out, bad };
}

async function owner(req, env, route, s, se, later) {
  const DB = env.DB, t = now(), b = req.method === 'POST' ? await body(req) : {};
  const q = new URL(req.url).searchParams;

  if (route === 'home') {
    const today = dayOf(t), yest = dayOf(t - 86400), mid = t - (t % 86400);
    const q1 = [
      ['visitors', 'SELECT COUNT(DISTINCT vid) n FROM hits WHERE day = ?', today], ['visitorsY', 'SELECT COUNT(DISTINCT vid) n FROM hits WHERE day = ?', yest],
      ['online', 'SELECT COUNT(DISTINCT vid) n FROM hits WHERE ts > ?', t - 300], ['signups', 'SELECT COUNT(*) n FROM users WHERE created >= ?', mid],
      ['signupsY', 'SELECT COUNT(*) n FROM users WHERE created >= ? AND created < ?', mid - 86400, mid], ['users', 'SELECT COUNT(*) n FROM users'],
      ['paid', "SELECT COUNT(*) n FROM users WHERE plan != 'free' AND (plan = 'lifetime' OR plan_until > ?)", t], ['active', 'SELECT COUNT(*) n FROM users WHERE last_seen > ?', t - 86400],
      ['wallets', 'SELECT COUNT(*) n FROM site_wallets'], ['expiring', "SELECT COUNT(*) n FROM users WHERE plan NOT IN ('free','lifetime') AND plan_until > ? AND plan_until < ?", t, t + 7 * 86400],
      ['errors', "SELECT COUNT(*) n FROM events WHERE level = 'error' AND ts > ?", t - 86400], ['warns', "SELECT COUNT(*) n FROM events WHERE level = 'warn' AND ts > ?", t - 86400],
      ['keys', 'SELECT COUNT(*) n FROM apikeys'], ['keysBad', "SELECT COUNT(*) n FROM apikeys WHERE status IN ('error','warn')"], ['requests', 'SELECT n FROM stats WHERE day = ? AND k = ?', today, 'req'],
      ['payReview', "SELECT COUNT(*) n FROM payments WHERE status = 'review'"], ['payToday', "SELECT COALESCE(SUM(got), 0) n FROM payments WHERE status = 'paid' AND paid_at >= ?", dayStart(t, q.get('tz'))],
      ['issues', "SELECT ts, level, src, msg, fix FROM events WHERE level = 'error' AND ts > ? ORDER BY id DESC LIMIT 3", t - 86400], ['activity', 'SELECT ts, level, src, msg FROM events ORDER BY id DESC LIMIT 8']];
    const res = await DB.batch(q1.map(([, sql, ...a]) => DB.prepare(sql).bind(...a)));   // one trip to the database
    const out = { settings: { site_live: s.site_live, signups: s.signups, alerts: s.alerts } };
    q1.forEach(([k], i) => { const rows = res[i].results || []; out[k] = k === 'issues' || k === 'activity' ? rows : (rows[0] ? rows[0].n || 0 : 0); });
    out.keysMissing = Object.keys(KEY_NAMES).length - out.keys;
    return json(req, { ok: true, home: out });
  }

  if (route === 'settings' && req.method === 'GET') {
    const out = { ...s };
    for (const k of Object.keys(out)) if (k.startsWith('salt_') || k === 'hook_secret') delete out[k];
    out.prices = JSON.parse(s.prices);
    out.signedInAgo = t - se.created;
    return json(req, { ok: true, settings: out });
  }
  if (route === 'settings' && req.method === 'POST') {
    const ch = b.changes || {};
    for (const [k, v] of Object.entries(ch)) {
      if (!(k in DEFAULTS) || k.startsWith('hook_')) return fail(req, 400, 'Unknown setting ' + k);
      if (SENSITIVE.includes(k) && t - se.created > FRESH_SIGNIN) return fail(req, 403, 'For safety, sign out and sign in again, then change this within 15 minutes');
      let val = v;
      if (['site_live', 'signups', 'payments', 'founder', 'alerts'].includes(k)) val = v === true || v === '1' || v === 1 ? '1' : '0';
      if (['founder_max', 'free_tokens', 'free_wallets', 'paid_wallets'].includes(k)) { val = Math.round(Number(v)); if (!(val >= 0 && val <= 1e6)) return fail(req, 400, 'Enter a number'); }
      if (['fl_hr', 'fl_day'].includes(k)) { val = Math.round(Number(v)); if (!(val >= (k === 'fl_hr' ? 5 : 1000) && val <= 1e7)) return fail(req, 400, k === 'fl_hr' ? 'Enter 5 or more' : 'Enter 1,000 or more'); }
      if (['rx_swaps', 'rx_creates', 'rx_xfers', 'rx_supply_on', 'rx_min_on', 'bot_watch', 'fl_on', 'fl_day_on'].includes(k)) val = v === true || v === '1' || v === 1 ? '1' : '0';
      if (k === 'rx_types') { if (!['trade', 'any'].includes(v)) return fail(req, 400, 'Pick trading only or any'); }
      if (['rx_min_sol', 'rx_supply', 'bot_del_days'].includes(k)) { val = Number(v); if (!(val >= 0 && val <= 100000)) return fail(req, 400, 'Enter a number'); }
      if (k === 'botrules') { val = typeof v === 'string' ? v : JSON.stringify(v); if (val.length > 4000) return fail(req, 400, 'Rules too long'); try { JSON.parse(val || '{}'); } catch (e) { return fail(req, 400, 'Rules are not valid'); } }
      if (k === 'devrules') { val = typeof v === 'string' ? v : JSON.stringify(v); if (val.length > 8000) return fail(req, 400, 'Rules too long'); try { JSON.parse(val || '{}'); } catch (e) { return fail(req, 400, 'Rules are not valid'); } }
      if (k === 'prices') {
        const p = typeof v === 'string' ? JSON.parse(v) : v;
        for (const pk of Object.keys(PLANS)) if (!(Number(p[pk]) > 0 && Number(p[pk]) < 10000)) return fail(req, 400, 'Every price must be a number above 0');
        val = JSON.stringify(Object.fromEntries(Object.keys(PLANS).map(pk => [pk, Math.round(Number(p[pk]) * 1000) / 1000])));
      }
      if (k === 'pay_wallet' && !isWallet(String(v))) return fail(req, 400, 'Not a valid Solana wallet address');
      if (k === 'owner_wallets' && csv(v).some(w => !isWallet(w))) return fail(req, 400, 'One of the owner wallets is not valid');
      if (k === 'owner_emails' && csv(v).some(e => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))) return fail(req, 400, 'One of the owner emails is not valid');
      if (k === 'announce') val = String(v).slice(0, 140);
      if (k === 'google_client_id' && v && !/^[\w.-]+\.apps\.googleusercontent\.com$/.test(String(v).trim())) return fail(req, 400, 'That does not look like a Google client ID (it ends with .apps.googleusercontent.com)');
      await setSetting(env, k, typeof val === 'string' ? val.trim() : val);
      if (SENSITIVE.includes(k)) await logEvent(env, 'warn', 'settings', `Owner changed ${k.replace('_', ' ')}`);
    }
    return json(req, { ok: true });
  }

  // ---- API keys ----
  if (route === 'keys' && req.method === 'GET') {
    const rows = (await DB.prepare('SELECT * FROM apikeys').all()).results || [];
    const by = Object.fromEntries(rows.map(r => [r.name, r]));
    const today = dayOf(t);
    const st = Object.fromEntries(((await DB.prepare('SELECT k, n FROM stats WHERE day = ?').bind(today).all()).results || []).map(r => [r.k, r.n]));
    return json(req, { ok: true, keys: Object.entries(KEY_NAMES).map(([name, label]) => {
      const r = by[name];
      return { name, label, set: !!r, masked: r ? mask(r.value) : '', status: r ? r.status : 'missing', note: r ? r.note : '', checked: r ? r.checked : 0, callsToday: st['call_' + name] || 0 };
    }), requestsToday: st.req || 0 });
  }
  // ---- plan limits: real usage from each service (cached 2 min) ----
  if (route === 'usage' && req.method === 'POST' && b.cfPlan) { await setSetting(env, 'cf_plan', b.cfPlan === 'paid' ? 'paid' : 'free'); await setSetting(env, 'usage_cache', ''); return json(req, { ok: true }); }
  if (route === 'usage' && req.method === 'POST') {
    const id = String(b.heliusProject || '').trim();
    if (id && !/^[A-Za-z0-9-]{6,64}$/.test(id)) return fail(req, 400, 'That project ID looks wrong — copy it from your Helius dashboard');
    await setSetting(env, 'helius_project', id); await setSetting(env, 'usage_cache', '');
    return json(req, { ok: true });
  }
  if (route === 'usage' && req.method === 'GET') {
    const s2 = await getSettings(env), fresh = q.get('fresh') === '1';
    let cache = null; try { cache = JSON.parse(s2.usage_cache || 'null'); } catch (e) { }
    if (cache && !fresh && t - cache.t < 120) return json(req, { ok: true, usage: cache.u, project: s2.helius_project || '' });
    const J = async (u, h) => { try { const r = await fetch(u, { headers: { accept: 'application/json', ...h } }); const j = await r.json().catch(() => null); return { ok: r.ok, code: r.status, j }; } catch (e) { return { ok: false, code: -1, j: null }; } };
    const nz = v => (typeof v === 'number' && isFinite(v) ? v : null);
    const U = {};
    // Helius — Admin API, needs the project ID
    const hk = await getKey(env, 'helius');
    if (!hk) U.helius = { state: 'nokey' };
    else if (!s2.helius_project) U.helius = { state: 'noproject' };
    else {
      const r = await J(`https://admin-api.helius.xyz/v0/admin/projects/${encodeURIComponent(s2.helius_project)}/usage`, { 'X-Api-Key': hk }); await bump(env, 'call_helius');
      if (!r.ok || !r.j) U.helius = { state: 'error', note: r.code === 401 || r.code === 403 ? 'This key can\'t see that project' : r.code === 404 ? 'Project not found — check the ID' : `Helius answered ${r.code}` };
      else { const j = r.j, sd = j.subscriptionDetails || {}, cr = j.credits || {};
        const used = nz(j.creditsUsed), left = nz(j.creditsRemaining), limit = nz(sd.creditsLimit) ?? (used != null && left != null ? used + left : null);
        const parts = Object.entries(cr).filter(([, v]) => typeof v === 'number' && v > 0).sort((a, b2) => b2[1] - a[1]);
        const NAMES = { rpc: 'RPC', enhancedApi: 'Enhanced API', walletApi: 'Wallet API', das: 'DAS', webhooks: 'Webhooks', laserstreamGrpc: 'LaserStream', laserstreamWebsocket: 'WebSocket', archival: 'Archival', other: 'Other' };
        const tot = parts.reduce((a, [, v]) => a + v, 0);
        U.helius = { state: 'ok', plan: sd.plan || 'free', used, left, limit, resets: (j.creditCycle && j.creditCycle.end) || (sd.billingCycle && sd.billingCycle.end) || null, start: (j.creditCycle && j.creditCycle.start) || (sd.billingCycle && sd.billingCycle.start) || null,
          top: parts.length && tot ? `${NAMES[parts[0][0]] || parts[0][0]} ${Math.round(100 * parts[0][1] / tot)}%` : null }; }
    }
    // Solana Tracker — /credits (left) + /subscription (plan, plan credits, renewal); one call at a time
    const sk = await getKey(env, 'stracker');
    if (!sk) U.stracker = { state: 'nokey' };
    else {
      const a = await J('https://data.solanatracker.io/credits', { 'x-api-key': sk }); await bump(env, 'call_stracker');
      if (!globalThis.__FAST_TEST) await sleep(1100);
      const c = await J('https://data.solanatracker.io/subscription', { 'x-api-key': sk }); await bump(env, 'call_stracker');
      if (!a.ok && !c.ok) U.stracker = { state: 'error', note: a.code === 429 || c.code === 429 ? 'Too many calls — try again in a minute' : `Solana Tracker answered ${a.code}` };
      else { const left = nz(a.j && a.j.credits), sub = (c.ok && c.j) || {};
        // Solana Tracker answers credits left, not the plan size → published Data API plan sizes (1 credit = 1 call)
        const PLAN = { free: 2500, advanced: 200000, pro: 1000000 }, pk = String(sub.plan || '').toLowerCase().trim();
        const limit = PLAN[pk] && left != null && PLAN[pk] >= left ? PLAN[pk] : null;
        U.stracker = { state: 'ok', plan: sub.plan || null, left, limit, used: limit != null ? limit - left : null, resets: sub.next_billing_date || null, status: sub.status || null }; }
    }
    // Birdeye — credits endpoint (optional; not every plan answers it)
    const bk = await getKey(env, 'birdeye');
    if (!bk) U.birdeye = { state: 'nokey' };
    else {
      const r = await J('https://public-api.birdeye.so/utils/v1/credits', { 'X-API-KEY': bk, 'x-chain': 'solana' }); await bump(env, 'call_birdeye');
      const d = r.j && (r.j.data || r.j), used = nz(d && d.usage && d.usage.total), left = nz(d && d.remaining && d.remaining.total);
      U.birdeye = r.ok && (used != null || left != null) ? { state: 'ok', used, left, limit: used != null && left != null ? used + left : null } : { state: 'na' };
    }
    // Cloudflare — requests we counted today against the free plan's daily limit
    const st = Object.fromEntries(((await DB.prepare('SELECT k, n FROM stats WHERE day = ?').bind(dayOf(t)).all()).results || []).map(r => [r.k, r.n]));
    await flushBumps(env);
    const st2 = Object.fromEntries(((await DB.prepare('SELECT k, n FROM stats WHERE day = ?').bind(dayOf(t)).all()).results || []).map(r => [r.k, r.n]));
    const dayFrac = Math.max(1 / 24, (t % 86400) / 86400), paid = s2.cf_plan === 'paid';
    const month = dayOf(t).slice(0, 7), mt = paid ? Object.fromEntries(((await DB.prepare("SELECT k, SUM(n) n FROM stats WHERE day >= ? AND k IN ('req','d1_read','d1_write') GROUP BY k").bind(month + '-01').all()).results || []).map(r => [r.k, r.n])) : {};
    const lim = (used, l, today) => ({ state: 'ok', used, limit: l, left: Math.max(0, l - used), resets: paid ? 'month' : 'midnight UTC', pace: paid ? null : Math.round(today / dayFrac) });
    U.cloudflare = paid ? lim(mt.req || 0, 10e6, st2.req || 0) : lim(st2.req || 0, 100000, st2.req || 0);
    U.d1read = paid ? lim(mt.d1_read || 0, 25e9, st2.d1_read || 0) : lim(st2.d1_read || 0, 5e6, st2.d1_read || 0);
    U.d1write = paid ? lim(mt.d1_write || 0, 50e6, st2.d1_write || 0) : lim(st2.d1_write || 0, 100000, st2.d1_write || 0);
    U.cfPlan = paid ? 'paid' : 'free';
    // runs out estimate for monthly credit plans: from our calls today
    const rate = k => Math.max(1, Math.round((st2[k] || 0) / dayFrac));
    if (U.stracker && U.stracker.state === 'ok' && U.stracker.left != null) U.stracker.daysLeft = Math.round(U.stracker.left / rate('call_stracker') * 10) / 10;
    if (U.helius && U.helius.state === 'ok' && U.helius.left != null && U.helius.used != null && U.helius.start) {   // Helius also spends credits on webhook events → use its own cycle numbers
      const st0 = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(U.helius.start) ? U.helius.start + 'T00:00:00Z' : U.helius.start), days = Math.max(0.25, (Date.now() - st0) / 864e5);
      if (isFinite(days) && U.helius.used > 0) U.helius.daysLeft = Math.round(U.helius.left / (U.helius.used / days) * 10) / 10; }
    // warn once a day when a service is over 90%
    for (const [k, v] of Object.entries(U)) if (v && v.state === 'ok' && v.limit && v.used != null && v.used / v.limit > 0.9) {
      const flag = 'usage_warn_' + k; if (s2[flag] !== dayOf(t)) { await setSetting(env, flag, dayOf(t)); await logEvent(env, 'warn', 'keys', `${{ helius: 'Helius', stracker: 'Solana Tracker', birdeye: 'Birdeye', cloudflare: 'Cloudflare requests', d1read: 'Database reads', d1write: 'Database writes' }[k]} is at ${Math.round(100 * v.used / v.limit)}% of its plan`, 'Upgrade that plan or slow down calls before it runs out'); } }
    await setSetting(env, 'usage_cache', JSON.stringify({ t, u: U }));
    return json(req, { ok: true, usage: U, project: s2.helius_project || '' });
  }
  if (route === 'keys' && req.method === 'POST') {
    const name = String(b.name || '');
    if (!KEY_NAMES[name]) return fail(req, 400, 'Unknown key');
    if (b.remove) { await DB.prepare('DELETE FROM apikeys WHERE name = ?').bind(name).run(); await logEvent(env, 'warn', 'keys', `${KEY_NAMES[name]} key removed`); return json(req, { ok: true }); }
    let value = b.value === undefined ? await getKey(env, name) : String(b.value).trim();
    if (!value) return fail(req, 400, 'Paste the key first');
    if (value.length > 200 || /\s/.test(value)) return fail(req, 400, 'That key has spaces or is too long — copy it again');
    const res = await testKey(name, value);
    await bump(env, 'call_' + name);
    await DB.prepare(`INSERT INTO apikeys(name, value, updated, status, checked, note) VALUES(?, ?, ?, ?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET value = excluded.value, updated = CASE WHEN apikeys.value = excluded.value THEN apikeys.updated ELSE excluded.updated END,
      status = excluded.status, checked = excluded.checked, note = excluded.note`).bind(name, value, t, res.status, t, res.note).run();
    if (b.value !== undefined) await logEvent(env, 'info', 'keys', `${KEY_NAMES[name]} key saved`);
    if (res.status !== 'ok') await logEvent(env, res.status === 'warn' ? 'warn' : 'error', 'keys', `${KEY_NAMES[name]}: ${res.note}`, res.status === 'warn' ? 'Wait for the limit to reset, or upgrade that plan' : 'Open Keys and paste a fresh key');
    return json(req, { ok: true, result: res, masked: mask(value) });
  }

  // ---- health ----
  if (route === 'health') {
    let db = 'ok';
    try { await DB.prepare('SELECT 1').first(); } catch (e) { db = 'error'; }
    const run = q.get('run') === '1';
    const keys = [];
    for (const [name, label] of Object.entries(KEY_NAMES)) {
      const r = await DB.prepare('SELECT * FROM apikeys WHERE name = ?').bind(name).first();
      if (!r) { keys.push({ name, label, status: 'missing', note: 'Not added' }); continue; }
      if (run) {
        const res = await testKey(name, r.value);
        await bump(env, 'call_' + name);
        await DB.prepare('UPDATE apikeys SET status = ?, checked = ?, note = ? WHERE name = ?').bind(res.status, t, res.note, name).run();
        if (res.status !== 'ok') await logEvent(env, res.status === 'warn' ? 'warn' : 'error', 'health', `${label}: ${res.note}`, res.status === 'warn' ? 'Wait for the limit to reset, or upgrade that plan' : 'Open Keys and paste a fresh key');
        keys.push({ name, label, ...res, checked: t });
      } else keys.push({ name, label, status: r.status, note: r.note, checked: r.checked });
    }
    const st = await DB.prepare('SELECT n FROM stats WHERE day = ? AND k = ?').bind(dayOf(t), 'req').first();
    const events = (await DB.prepare("SELECT ts, level, src, msg, fix FROM events WHERE level IN ('error','warn') ORDER BY id DESC LIMIT 30").all()).results;
    if (run) await logEvent(env, 'info', 'health', 'Full check run');
    const tr = await memo('tr24', 60000, () => DB.prepare('SELECT COUNT(*) n FROM trades WHERE ts > ?').bind(t - 86400).first());
    return json(req, { ok: true, health: { server: 'ok', db, keys, requestsToday: st ? st.n : 0, events, hook: { on: !!s.hook_id, err: s.hook_err || '', trades24h: tr ? tr.n : 0 } } });
  }
  if (route === 'events/clear' && req.method === 'POST') {
    await DB.prepare("DELETE FROM events WHERE level IN ('error','warn')").run();
    return json(req, { ok: true });
  }

  // ---- live tracking ----
  if (route === 'hook' && req.method === 'GET') {
    const r = await memo('hook', 60000, () => DB.batch([DB.prepare('SELECT COUNT(*) n, MAX(ts) last FROM trades WHERE ts > ?').bind(t - 86400), DB.prepare('SELECT COUNT(*) n FROM site_wallets WHERE hidden = 0'), DB.prepare('SELECT COUNT(DISTINCT wallet) n FROM user_wallets')]));
    const a = r[0].results[0] || {};
    return json(req, { ok: true, hook: { on: !!s.hook_id, id: s.hook_id || '', count: +s.hook_count || 0, synced: +s.hook_synced || 0, err: s.hook_err || '',
      trades24h: a.n || 0, lastTrade: a.last || 0, siteWallets: r[1].results[0].n, userWallets: r[2].results[0].n,
      flOff: s.fl_off || '', flOk: s.fl_ok === dayOf(), flood: { on: s.fl_on !== '0', hr: +s.fl_hr || 50, dayOn: s.fl_day_on !== '0', day: +s.fl_day || 25000,
        today: ((await DB.prepare("SELECT k, n FROM stats WHERE day = ? AND k IN ('hook_in', 'flood_cut')").bind(dayOf()).all()).results || []).reduce((o, x) => (o[x.k] = x.n, o), {}) } } });
  }
  if (route === 'hook' && req.method === 'POST') {
    if (b.action === 'off') {
      await hookOff(env, s); await setSetting(env, 'fl_off', ''); await logEvent(env, 'warn', 'tracking', 'Live tracking turned off');
      return json(req, { ok: true });
    }
    if (s.fl_off) { await setSetting(env, 'fl_off', ''); await setSetting(env, 'fl_ok', dayOf()); if (MEM.flD) MEM.flD.off = false; }   // you turned it back on today → daily limit skipped until tomorrow
    const res = await syncHook(env, new URL(req.url).origin);
    if (res.ok) await logEvent(env, 'info', 'tracking', `Live tracking synced · ${res.count} wallets`);
    return res.ok ? json(req, { ok: true, result: res }) : fail(req, 400, res.error);
  }

  // ---- main wallet ----
  if (route === 'wallet') {
    const w = s.pay_wallet, key = await getKey(env, 'helius');
    let sol = null, err = '';
    if (!key) err = 'Add your Helius key (More → Keys) to see the live balance';
    else {
      try {
        const r = await fetch('https://mainnet.helius-rpc.com/?api-key=' + encodeURIComponent(key), { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getBalance', params: [w] }) });
        await bump(env, 'call_helius');
        const j = r.ok ? await r.json() : null;
        if (j && j.result && typeof j.result.value === 'number') sol = j.result.value / 1e9; else err = 'Helius did not answer (' + r.status + ')';
      } catch (e) { err = 'Could not reach Helius'; }
    }
    const sold = await DB.prepare("SELECT COUNT(*) n FROM users WHERE plan = 'lifetime'").first();
    const px = await solPrice();
    return json(req, { ok: true, wallet: { address: w, sol, error: err, founderSold: sold ? sold.n : 0, founderMax: Number(s.founder_max), usd: px.usd } });
  }

  // ---- payments ----
  if (route === 'payments' && req.method === 'GET') {
    later(recheckPending(env, 10).catch(() => { }));   // look for anything people paid and then closed the app
    const f = ['all', 'paid', 'review', 'pending'].includes(q.get('filter')) ? q.get('filter') : 'all';
    const lim = Math.min(200, Math.max(1, Number(q.get('limit')) || 30));
    const where = { all: "p.status IN ('paid', 'review', 'refunded')", paid: "p.status = 'paid'", review: "p.status = 'review'", pending: "p.status = 'pending'" }[f];
    const midDay = dayStart(t, q.get('tz'));
    const sum = from => DB.prepare("SELECT COUNT(*) n, COALESCE(SUM(got), 0) l, COALESCE(SUM(got / 1e9 * usd), 0) r FROM payments WHERE status = 'paid' AND paid_at >= ?").bind(from);
    const r = await DB.batch([sum(midDay), sum(t - 7 * 86400), sum(0),
      DB.prepare("SELECT SUM(status = 'review') review, SUM(status = 'pending' AND created > ?) pending, SUM(status = 'paid') paid, SUM(status = 'refunded') refunded FROM payments").bind(t - 3600),
      DB.prepare(`SELECT p.*, u.wallet uwallet, u.email uemail, u.name uname FROM payments p LEFT JOIN users u ON u.id = p.user_id WHERE ${where}
        ORDER BY COALESCE(NULLIF(p.paid_at, 0), p.created) DESC LIMIT ?`).bind(lim + 1)]);
    const px = await solPrice();
    const tot = i => { const x = r[i].results[0] || {}; return { n: x.n || 0, sol: solOf(x.l || 0), usd: Math.round((x.r || 0) * 100) / 100 }; };
    const rows = r[4].results || [];
    return json(req, { ok: true, income: { today: tot(0), week: tot(1), all: tot(2) }, counts: r[3].results[0] || {}, usdNow: px.usd, more: rows.length > lim,
      payments: rows.slice(0, lim).map(p => ({ id: p.id, plan: p.plan, planName: PLANS[p.plan] ? PLANS[p.plan].name : p.plan, sol: solOf(p.lamports), got: solOf(p.got), status: p.status,
        sig: p.sig || '', payer: p.payer, created: p.created, paidAt: p.paid_at, until: p.until_after, before: p.until_before, usd: p.usd, note: p.note, ref: p.ref,
        user: { id: p.user_id, wallet: p.uwallet || '', email: p.uemail || '', name: p.uname || '' } })) });
  }
  if (route === 'payments/action' && req.method === 'POST') {
    const p = await DB.prepare('SELECT * FROM payments WHERE id = ?').bind(Number(b.id)).first();
    if (!p) return fail(req, 404, 'Payment not found');
    if (b.action === 'refunded') {
      if (p.status !== 'review') return fail(req, 400, 'Only payments that need a refund can be marked refunded');
      await DB.prepare("UPDATE payments SET status = 'refunded', note = ? WHERE id = ?").bind((p.note ? p.note + ' · ' : '') + 'refunded ' + dayOf(t), p.id).run();
      await logEvent(env, 'info', 'payments', `Marked refunded: ${solOf(p.got)} SOL to ${p.payer ? short4(p.payer) : 'payer'}`);
      return json(req, { ok: true });
    }
    if (b.action === 'recheck') {
      if (p.status !== 'pending' && p.status !== 'expired') return fail(req, 400, 'This payment is already done');
      if (p.status === 'expired') await DB.prepare("UPDATE payments SET status = 'pending' WHERE id = ?").bind(p.id).run();
      const key = await getKey(env, 'helius'); if (!key) return fail(req, 400, 'Add your Helius key first');
      const r = await checkPayment(env, { ...p, status: 'pending' }, key);
      if (r.status === 'pending' && p.status === 'expired') await DB.prepare("UPDATE payments SET status = 'expired' WHERE id = ? AND status = 'pending'").bind(p.id).run();
      return json(req, { ok: true, status: r.status === 'pending' && p.status === 'expired' ? 'expired' : r.status });
    }
    return fail(req, 400, 'Unknown action');
  }

  // ---- key-safe pass-through for the dashboard's leaderboards and Winner Lab (keys never leave the server) ----
  if (route === 'proxy' && req.method === 'POST') {
    const svc = b.svc;
    let upstream;
    if (svc === 'st' || svc === 'be') {
      const p = String(b.path || '');
      const okPath = svc === 'st' ? /^\/(v2\/pnl\/|tokens\/|chart\/|price|search|deployer\/|first-buyers\/|pnl\/|top-traders\/)/ : /^\/(trader\/gainers-losers|defi\/price|defi\/v3\/token\/)/;
      if (!okPath.test(p) || p.length > 600) return fail(req, 400, 'This request is not allowed');
      const key = await getKey(env, svc === 'st' ? 'stracker' : 'birdeye');
      if (!key) return fail(req, 400, `Add your ${svc === 'st' ? 'Solana Tracker' : 'Birdeye'} key in More → API keys`);
      upstream = await fetch((svc === 'st' ? 'https://data.solanatracker.io' : 'https://public-api.birdeye.so') + p,
        { headers: svc === 'st' ? { 'x-api-key': key, accept: 'application/json' } : { 'X-API-KEY': key, 'x-chain': 'solana', accept: 'application/json' } });
      await bump(env, svc === 'st' ? 'call_stracker' : 'call_birdeye');
    } else if (svc === 'hel') {
      const allowed = ['getSignaturesForAddress', 'getTransaction', 'getMultipleAccounts', 'getBalance', 'getAccountInfo', 'getTokenAccountsByOwner', 'getTokenLargestAccounts', 'getAsset'];
      if (!allowed.includes(b.method)) return fail(req, 400, 'This request is not allowed');
      const key = await getKey(env, 'helius');
      if (!key) return fail(req, 400, 'Add your Helius key in More → API keys');
      upstream = await fetch('https://mainnet.helius-rpc.com/?api-key=' + encodeURIComponent(key), { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: b.method, params: Array.isArray(b.params) ? b.params : [] }) });
      await bump(env, 'call_helius');
    } else return fail(req, 400, 'Unknown service');
    // body is streamed through untouched (no parsing = little server time); the real status rides in a header
    return new Response(upstream.body, { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-up': String(upstream.status), ...cors(req) } });
  }
  // ---- Feed rules + Launchpads (owner) ----
  if (route === 'rules' && req.method === 'GET') return json(req, { ok: true, rules: rulesOf(s) });
  if (route === 'rules' && req.method === 'POST') {
    const cur = rulesOf(s), inp = b.rules || {};
    for (const g of ['hot', 'spk', 'dev']) for (const k of Object.keys(cur[g])) { const x = inp[g] && inp[g][k]; if (!x) continue; cur[g][k].on = x.on ? 1 : 0; if ('v' in cur[g][k] && x.v != null) { const n = +x.v; if (!(isFinite(n) && n >= 0 && n <= 1e9)) return fail(req, 400, 'Enter a number for ' + k); cur[g][k].v = n; } }
    await setSetting(env, 'rules', JSON.stringify(cur)); await logEvent(env, 'info', 'rules', 'Feed rules changed');
    return json(req, { ok: true, rules: cur });
  }
  if (route === 'launchpads' && req.method === 'GET') {
    const L = await lpState(env, s);
    return json(req, { ok: true, known: LP_REG.map(([n]) => ({ name: n, on: !!L.on[n] })), seen: Object.entries(L.seen).filter(([k]) => !LP_KEY[k.toLowerCase()]).map(([k, v]) => ({ name: k, on: !!L.on[k], first: v.first, example: v.example })) });
  }
  if (route === 'launchpads' && req.method === 'POST') {
    const L = await lpState(env, s); let saved = {}; try { saved = JSON.parse(s.lps || '{}'); } catch (e) { }
    for (const [k, v] of Object.entries(b.set || {})) if (k in L.on) saved[k] = !!v;
    await setSetting(env, 'lps', JSON.stringify(saved));
    return json(req, { ok: true });
  }
  // ---- past trades: fill the feed with KOL / smart trades from before live tracking was on (phone loops until done) ----
  if (route === 'backfill' && req.method === 'POST') {
    const key = await getKey(env, 'helius'); if (!key) return fail(req, 400, 'Add your Helius key first (More → API keys)');
    const hours = [6, 24, 48].includes(+b.hours) ? +b.hours : 24, from = Math.max(0, +b.offset || 0) | 0, since = now() - hours * 3600;
    // the phone shrinks a round (wallets, pages, page size) when Cloudflare cuts one off for using too much time
    const N = Math.min(8, Math.max(1, +b.n || 8) | 0), PAGES = Math.min(3, Math.max(1, +b.pages || 3) | 0), LIM = [25, 50, 100].includes(+b.lim) ? +b.lim : 100, T0 = Date.now();
    const all = ((await env.DB.prepare('SELECT wallet FROM site_wallets WHERE hidden = 0 ORDER BY wallet').all()).results || []).map(x => x.wallet);
    const part = all.slice(from, from + N), st = env.DB.prepare('INSERT OR IGNORE INTO trades(ts, wallet, mint, side, sol, sig, amt) VALUES(?, ?, ?, ?, ?, ?, ?)');
    let found = 0, saved = 0, calls = 0, did = 0; const errs = [];
    for (const w of part) {
      if (did && Date.now() - T0 > 15000) break;                                             // stop early; the phone carries on from the next wallet
      let before = '', rows = [];
      for (let pg = 0; pg < PAGES; pg++) {                                                       // up to 300 newest transactions per wallet
        if (calls) await sleep(550);                                                         // free plan: 2 calls a second
        const u = `https://mainnet.helius-rpc.com/v0/addresses/${w}/transactions?api-key=${encodeURIComponent(key)}&limit=${LIM}&sort-order=desc&gte-time=${since}` + (before ? '&before-signature=' + before : '');
        let list = null, code = 0;
        try { const r = await fetch(u); calls++; code = r.status; list = r.ok ? await r.json() : null; } catch (e) { code = -1; }
        if (!Array.isArray(list)) { if (code === 429) { await sleep(1500); pg--; if (calls > 40) break; continue; } errs.push(`${short4(w)}: Helius answered ${code}`); break; }
        for (const tx of list) { if (!tx || !tx.signature || tx.transactionError || (tx.timestamp || 0) < since) continue; const tr = parseTrade(tx, w);
          if (tr) rows.push([tx.timestamp, w, tr.m, tr.side, Math.round(tr.sol * 1000) / 1000, tx.signature, tr.amt || 0]); }
        if (list.length < LIM) break; before = list[list.length - 1].signature;
      }
      found += rows.length;
      if (rows.length) { const res = await env.DB.batch(rows.map(r => st.bind(...r))); saved += res.reduce((a, x) => a + ((x.meta && x.meta.changes) || 0), 0); }
      did++;
    }
    await bump(env, 'call_helius', calls);
    const next = from + did, done = next >= all.length;
    if (done) await logEvent(env, 'info', 'tracking', `Past trades loaded (${hours}h) for ${all.length} wallets`);
    return json(req, { ok: true, hours, total: all.length, next, done, found, saved, errors: errs.slice(0, 5) });
  }
  // ---- data test: compare Solana Tracker fees + price-change time frames with DexScreener on real tokens ----
  if (route === 'datatest' && req.method === 'POST') {
    const key = await getKey(env, 'stracker');
    if (!key) return fail(req, 400, 'Add your Solana Tracker key in More → API keys');
    const st = async p => { const r = await fetch('https://data.solanatracker.io' + p, { headers: { 'x-api-key': key, accept: 'application/json' } }); await bump(env, 'call_stracker');
      const j = await r.json().catch(() => null); return { status: r.status, j }; };
    let mints = (Array.isArray(b.mints) ? b.mints : []).map(x => String(x).trim()).filter(x => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x));
    mints = [...new Set(mints)].slice(0, 5);
    let source = 'yours';
    if (!mints.length) {
      const hot = (await DB.prepare("SELECT mint, COUNT(DISTINCT wallet) n FROM trades WHERE ts > ? AND side = 'buy' GROUP BY mint ORDER BY n DESC LIMIT 5").bind(t - 4 * 3600).all()).results || [];
      mints = hot.map(r => r.mint); source = 'feed';
      if (!mints.length) { const tr = await st('/tokens/trending/1h'); mints = (Array.isArray(tr.j) ? tr.j : []).map(x => x && x.token && x.token.mint).filter(Boolean).slice(0, 5); source = 'trending'; }
    }
    if (!mints.length) return fail(req, 400, 'No tokens found to test — paste some addresses');
    let dex = {};
    try { const r = await fetch('https://api.dexscreener.com/tokens/v1/solana/' + mints.join(',')); const list = r.ok ? await r.json() : [];
      for (const p of Array.isArray(list) ? list : []) { const a = p.baseToken && p.baseToken.address; if (!a || !mints.includes(a)) continue; if (!dex[a] || ((p.liquidity || {}).usd || 0) > ((dex[a].liquidity || {}).usd || 0)) dex[a] = p; } } catch (e) { }
    const out = [];
    for (const m of mints) {
      const [ti, ss] = await Promise.all([st('/tokens/' + m), st('/stats/' + m)]);
      const info = ti.j || {}, stats = ss.j || {}, d = dex[m];
      const ev = {}; for (const [k, v] of Object.entries(info.events || {})) ev[k] = v && typeof v.priceChangePercentage === 'number' ? v.priceChangePercentage : null;
      const sv = {}; for (const [k, v] of Object.entries(stats || {})) if (v && typeof v === 'object' && 'priceChangePercentage' in v) sv[k] = { pc: v.priceChangePercentage, buyers: v.buyers ?? null, sellers: v.sellers ?? null };
      out.push({ mint: m, symbol: (info.token && info.token.symbol) || (d && d.baseToken && d.baseToken.symbol) || '', status: { info: ti.status, stats: ss.status },
        fees: info.risk && info.risk.fees != null ? info.risk.fees : null, poolFees: (info.pools || []).map(p => p && p.fees).filter(x => x != null).slice(0, 3),
        events: ev, stats: sv, dex: d && d.priceChange ? { '5m': d.priceChange.m5 ?? null, '1h': d.priceChange.h1 ?? null, '6h': d.priceChange.h6 ?? null, '24h': d.priceChange.h24 ?? null } : null,
        volume24h: d && d.volume ? d.volume.h24 : null, pools: (info.pools || []).slice(0, 3).map(p => ({ market: p && p.market || '', launchpad: p && (p.launchpad || p.launchpadName || p.platform) || '', fields: p ? Object.keys(p).join(', ') : '' })), tokenFields: info.token ? Object.keys(info.token).join(', ') : '' });
    }
    await logEvent(env, 'info', 'datatest', `Data test run on ${out.length} token${out.length > 1 ? 's' : ''}`);
    return json(req, { ok: true, source, tokens: out });
  }
  if (route === 'wallets/ids') {
    const rows = (await DB.prepare('SELECT wallet FROM site_wallets').all()).results || [];
    return json(req, { ok: true, ids: rows.map(r => r.wallet) });
  }

  // ---- site wallets ----
  if (route === 'wallets' && req.method === 'GET') {
    const kind = q.get('kind') || 'all', sort = q.get('sort') || 'new', search = (q.get('q') || '').trim();
    const off = Math.max(0, Number(q.get('offset')) || 0), lim = Math.min(200, Math.max(1, Number(q.get('limit')) || 10));
    const where = [], args = [];
    if (kind === 'kol' || kind === 'smart' || kind === 'dev') { where.push('kind = ? AND hidden = 0'); args.push(kind); }
    else if (kind === 'hidden') where.push('hidden = 1');
    else if (kind === 'bot') { where.push('hidden = 2'); const why = q.get('why'); if (['nonstop', 'spam', 'tiny', 'flip', 'flood'].includes(why)) { where.push("(',' || bot_why || ',') LIKE ?"); args.push('%,' + why + ',%'); } }
    else where.push('hidden <> 2');
    if (search) { where.push('(wallet LIKE ? OR name LIKE ? OR handle LIKE ?)'); const l = '%' + search.replace(/^@/, '').replace(/[%_]/g, '') + '%'; args.push(l, l, l); }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const order = { new: kind === 'bot' ? 'bot_at DESC' : 'added DESC', old: 'added ASC', name: "CASE WHEN name = '' THEN 1 ELSE 0 END, name COLLATE NOCASE ASC", kind: 'kind ASC, added DESC', events: 'bot_n DESC', avg: 'bot_avg ASC', toks: 'bot_toks DESC' }[sort] || 'added DESC';
    const total = await DB.prepare(`SELECT COUNT(*) n FROM site_wallets ${w}`).bind(...args).first();
    const rows = (await DB.prepare(`SELECT * FROM site_wallets ${w} ORDER BY ${order} LIMIT ? OFFSET ?`).bind(...args, lim, off).all()).results;
    const sum = await DB.prepare("SELECT COUNT(*) total, SUM(kind = 'kol' AND hidden = 0) kol, SUM(kind = 'smart' AND hidden = 0) smart, SUM(kind = 'dev' AND hidden = 0) dev, SUM(hidden = 1) hidden, SUM(hidden = 2) bot FROM site_wallets").first();
    let share = null; if (kind === 'bot') { const a = await DB.prepare("SELECT SUM(CASE WHEN sw.hidden = 2 THEN w.n ELSE 0 END) b, SUM(w.n) n FROM wallet_act w LEFT JOIN site_wallets sw ON sw.wallet = w.wallet WHERE w.hr > ?").bind(Math.floor(t / 3600) - 24).first(); share = a && a.n ? Math.round(a.b / a.n * 100) : null; }
    return json(req, { ok: true, total: total.n, rows, share, summary: { total: sum.total || 0, kol: sum.kol || 0, smart: sum.smart || 0, dev: sum.dev || 0, hidden: sum.hidden || 0, bot: sum.bot || 0 } });
  }
  if (route === 'wallets/bot' && req.method === 'POST') {   // Bot list actions: delete / keep (not a bot, never flag) / back
    const ws = (Array.isArray(b.wallets) ? b.wallets : []).filter(isWallet).slice(0, 5000), a = b.action;
    if (!ws.length || !['delete', 'keep', 'back'].includes(a)) return fail(req, 400, 'Pick wallets and an action');
    let n = 0;
    for (let i = 0; i < ws.length; i += 90) { const part = ws.slice(i, i + 90), ph = part.map(() => '?').join(',');
      const r = await DB.prepare(a === 'delete' ? `DELETE FROM site_wallets WHERE hidden = 2 AND wallet IN (${ph})` : `UPDATE site_wallets SET hidden = 0, bot_why = '', bot_at = 0${a === 'keep' ? ', keep = 1' : ''} WHERE hidden = 2 AND wallet IN (${ph})`).bind(...part).run(); n += (r.meta && r.meta.changes) || 0; }
    if (a !== 'delete' || (await getSettings(env)).bot_watch === '1') { TRACKED.t = 0; if (MEM.base) MEM.base.clear(); await setSetting(env, 'hook_dirty', '1'); hookLater(env, s, later); }
    await logEvent(env, 'info', 'wallets', `Bot list: ${n} wallet${n === 1 ? '' : 's'} ${a === 'delete' ? 'deleted' : a === 'keep' ? 'kept (never flagged again)' : 'moved back'}`);
    return json(req, { ok: true, n });
  }
  if (route === 'wallets/act' && req.method === 'GET') {   // one wallet's last 24 h
    const w = q.get('wallet') || ''; if (!isWallet(w)) return fail(req, 400, 'Not a valid wallet');
    const st = (await botStats(env, [w]))[w] || null, f = st ? await flipSecs(env, w) : null;
    const hrs = (await DB.prepare('SELECT hr, n FROM wallet_act WHERE wallet = ? AND hr > ? ORDER BY hr').bind(w, Math.floor(t / 3600) - 24).all()).results || [];
    const last = (await DB.prepare('SELECT ts, mint, side, sol FROM trades WHERE wallet = ? ORDER BY ts DESC LIMIT 15').bind(w).all()).results || [];
    return json(req, { ok: true, stats: st, flip: f, hours: hrs, last });
  }
  if (route === 'bots/scan' && req.method === 'GET') return json(req, { ok: true, scan: await scanView(env, await scanState(env)) });
  if (route === 'bots/scan' && req.method === 'POST') {   // start / stop / step (dashboard open = faster) / delete (bots found by the last scan)
    const a = b.action; let st = await scanState(env);
    if (a === 'start') { if (!(await getKey(env, 'helius'))) return fail(req, 400, 'Add a Helius key first');
      const n = await DB.prepare('SELECT COUNT(*) n FROM site_wallets WHERE hidden = 0 AND keep = 0').first();
      st = { on: 1, started: now(), total: n.n || 0, done: 0, found: 0, ok: 0, fail: 0, spam: 0, cur: '', v: 2 }; await scanSave(env, st);
      await logEvent(env, 'info', 'wallets', `Bot scan started for ${st.total} wallets`); later(botScanStep(env, 100).catch(() => { })); }
    else if (a === 'stop') { st.on = 0; st.ended = now(); st.stopped = 1; await scanSave(env, st); }
    else if (a === 'step') st = await botScanStep(env, 100);
    else if (a === 'delete') { if (!st.started) return fail(req, 400, 'Run a scan first');
      const r = await DB.prepare('DELETE FROM site_wallets WHERE hidden = 2 AND bot_at >= ?').bind(st.started).run(); const n = (r.meta && r.meta.changes) || 0;
      if ((await getSettings(env)).bot_watch === '1') { TRACKED.t = 0; await setSetting(env, 'hook_dirty', '1'); }
      await logEvent(env, 'info', 'wallets', `Bot scan: ${n} bots deleted`); st.deleted = n; await scanSave(env, st); }
    else if (a === 'undo') { if (!st.started) return fail(req, 400, 'Run a scan first');   // every wallet the last scan flagged goes back to its list
      const r = await DB.prepare("UPDATE site_wallets SET hidden = 0, bot_why = '', bot_at = 0 WHERE hidden = 2 AND bot_why = 'nonstop' AND bot_at >= ?").bind(st.started).run(); const n = (r.meta && r.meta.changes) || 0;
      TRACKED.t = 0; if (MEM.base) MEM.base.clear(); await setSetting(env, 'hook_dirty', '1');
      await logEvent(env, 'info', 'wallets', `Bot scan undone: ${n} wallets moved back`); st.undone = n; st.on = 0; await scanSave(env, st); }
    else return fail(req, 400, 'Unknown action');
    return json(req, { ok: true, scan: await scanView(env, st) });
  }
  if (route === 'bots/check' && req.method === 'POST') return json(req, { ok: true, ...(await botSweep(env, true)) });
  if (route === 'hookstats' && req.method === 'GET') {
    const d = dayOf(), r = (await DB.prepare(`SELECT k, n FROM stats WHERE day = ? AND k IN ('hook_in', 'hook_saved', 'hook_dust', 'trades')`).bind(d).all()).results || [];
    const o = {}; for (const x of r) o[x.k] = x.n; for (const [k, n] of Object.entries(MEM.bumps || {})) { const [dd, kk] = k.split('|'); if (dd == d && kk in { hook_in: 1, hook_saved: 1, hook_dust: 1 }) o[kk] = (o[kk] || 0) + n; }
    return json(req, { ok: true, inN: o.hook_in || 0, saved: o.hook_saved || 0, dust: o.hook_dust || 0, types: (await getSettings(env)).hook_types || 'ANY' });
  }
  if (false) {
  }
  if (route === 'wallets/add' && req.method === 'POST') {
    // items = [{ wallet, name, handle, kind }] (names kept exactly, e.g. "MIG2 dev"), or text lines
    const { list, bad } = Array.isArray(b.items) ? (() => { const out = [], seen = new Set(); let nb = 0;
      for (const x of b.items.slice(0, 20000)) { const w = x && String(x.wallet || '').trim(); if (!isWallet(w)) { nb++; continue; } if (seen.has(w)) continue; seen.add(w);
        out.push({ wallet: w, name: String(x.name || '').replace(/\s+/g, ' ').trim().slice(0, 40), handle: String(x.handle || '').replace(/^@/, '').trim().slice(0, 30), kind: ['kol', 'smart', 'dev'].includes(x.kind) ? x.kind : 'smart' }); }
      return { list: out, bad: nb }; })() : parseWallets(b.text);
    if (list.length > 20000) return fail(req, 400, 'Too many lines at once — split into files of 20,000');
    const existing = new Set();
    for (let i = 0; i < list.length; i += 90) {
      const chunk = list.slice(i, i + 90);
      const r = await DB.prepare(`SELECT wallet FROM site_wallets WHERE wallet IN (${chunk.map(() => '?').join(',')})`).bind(...chunk.map(x => x.wallet)).all();
      for (const row of r.results || []) existing.add(row.wallet);
    }
    if (['kol', 'smart', 'dev'].includes(b.kind)) for (const x of list) x.kind = b.kind;   // added from one list (KOL / Smart / Dev)
    const fresh = list.filter(x => !existing.has(x.wallet));
    const res = { add: fresh.length, dup: list.length - fresh.length, bad, kol: fresh.filter(x => x.kind === 'kol').length, smart: fresh.filter(x => x.kind === 'smart').length, dev: fresh.filter(x => x.kind === 'dev').length };
    if (b.dry) return json(req, { ok: true, preview: res });
    const src = ['manual', 'upload', 'leaderboard', 'lab', 'addon', 'suggestion', 'topdevs'].includes(b.source) ? b.source : 'manual';
    for (let i = 0; i < fresh.length; i += 50)
      await DB.batch(fresh.slice(i, i + 50).map(x => DB.prepare('INSERT OR IGNORE INTO site_wallets(wallet, name, handle, kind, source, added) VALUES(?, ?, ?, ?, ?, ?)')
        .bind(x.wallet, x.name, x.handle, x.kind, src, t)));
    if (fresh.length) { await logEvent(env, 'info', 'wallets', `${fresh.length} wallet${fresh.length > 1 ? 's' : ''} added (${src})`); hookLater(env, s, later); }
    return json(req, { ok: true, result: res });
  }
  if (route === 'wallets/edit' && req.method === 'POST') {
    if (!isWallet(b.wallet)) return fail(req, 400, 'Not a valid wallet');
    const kind = ['kol', 'dev'].includes(b.kind) ? b.kind : 'smart';
    await DB.prepare('UPDATE site_wallets SET name = ?, handle = ?, kind = ?, hidden = ? WHERE wallet = ?')
      .bind(String(b.name || '').slice(0, 40), String(b.handle || '').replace(/^@/, '').slice(0, 30), kind, b.hidden ? 1 : 0, b.wallet).run();
    return json(req, { ok: true });
  }
  if (route === 'wallets/delete' && req.method === 'POST') {
    let n = 0;
    if (b.all) {
      if (b.confirm !== 'DELETE') return fail(req, 400, 'Type DELETE to confirm');
      const r = await DB.prepare('DELETE FROM site_wallets').run(); n = r.meta ? r.meta.changes : 0;
    } else if (b.hidden) {
      const r = await DB.prepare('DELETE FROM site_wallets WHERE hidden = 1').run(); n = r.meta ? r.meta.changes : 0;
    } else {
      const ws = (Array.isArray(b.wallets) ? b.wallets : []).filter(isWallet);
      for (let i = 0; i < ws.length; i += 90) {
        const r = await DB.prepare(`DELETE FROM site_wallets WHERE wallet IN (${ws.slice(i, i + 90).map(() => '?').join(',')})`).bind(...ws.slice(i, i + 90)).run();
        n += r.meta ? r.meta.changes : 0;
      }
    }
    if (n) { await logEvent(env, 'warn', 'wallets', `${n} wallet${n > 1 ? 's' : ''} deleted`); hookLater(env, s, later); }
    return json(req, { ok: true, deleted: n });
  }
  if (route === 'wallets/restore' && req.method === 'POST') {
    const rows = (Array.isArray(b.rows) ? b.rows : []).filter(r => r && isWallet(r.wallet)).slice(0, 5000);
    for (let i = 0; i < rows.length; i += 50)
      await DB.batch(rows.slice(i, i + 50).map(x => DB.prepare('INSERT OR IGNORE INTO site_wallets(wallet, name, handle, kind, source, hidden, added) VALUES(?, ?, ?, ?, ?, ?, ?)')
        .bind(x.wallet, String(x.name || ''), String(x.handle || ''), x.kind === 'kol' ? 'kol' : 'smart', String(x.source || 'manual'), x.hidden ? 1 : 0, Number(x.added) || t)));
    return json(req, { ok: true, restored: rows.length });
  }
  if (route === 'wallets/export') {
    const rows = (await DB.prepare('SELECT wallet, name, handle, kind, hidden FROM site_wallets ORDER BY added').all()).results || [];
    const text = rows.map(r => [r.wallet, r.name, r.handle ? '@' + r.handle : '', r.handle ? '' : r.kind === 'kol' ? 'kol' : ''].filter(Boolean).join(' ')).join('\n');
    return json(req, { ok: true, count: rows.length, text });
  }
  if (route === 'wallets/balances' && req.method === 'POST') {
    const ws = (Array.isArray(b.wallets) ? b.wallets : []).filter(isWallet).slice(0, 100);
    const key = await getKey(env, 'helius');
    if (!key) return json(req, { ok: true, balances: {}, error: 'Add your Helius key to see balances' });
    const r = await fetch('https://mainnet.helius-rpc.com/?api-key=' + encodeURIComponent(key), { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [ws, { encoding: 'base64', dataSlice: { offset: 0, length: 0 } }] }) });
    await bump(env, 'call_helius');
    const j = r.ok ? await r.json() : null;
    if (!j || !j.result) return json(req, { ok: true, balances: {}, error: 'Helius did not answer (' + r.status + ')' });
    const out = {};
    ws.forEach((w, i) => { const a = j.result.value[i]; out[w] = a ? a.lamports / 1e9 : 0; });
    return json(req, { ok: true, balances: out });
  }

  // ---- users ----
  if (route === 'users' && req.method === 'GET') {
    const f = q.get('filter') || 'all', search = (q.get('q') || '').trim();
    const off = Math.max(0, Number(q.get('offset')) || 0), lim = Math.min(100, Number(q.get('limit')) || 20);
    const where = [], args = [];
    if (f === 'paid') { where.push("plan != 'free' AND (plan = 'lifetime' OR plan_until > ?)"); args.push(t); }
    if (f === 'free') { where.push("(plan = 'free' OR (plan != 'lifetime' AND plan_until <= ?))"); args.push(t); }
    if (f === 'expiring') { where.push("plan NOT IN ('free','lifetime') AND plan_until > ? AND plan_until < ?"); args.push(t, t + 7 * 86400); }
    if (f === 'blocked') where.push('blocked = 1'); else where.push('blocked = 0');
    if (search) { where.push('(wallet LIKE ? OR email LIKE ? OR name LIKE ?)'); const l = '%' + search.replace(/[%_]/g, '') + '%'; args.push(l, l, l); }
    const w = 'WHERE ' + where.join(' AND ');
    const total = await DB.prepare(`SELECT COUNT(*) n FROM users ${w}`).bind(...args).first();
    const rows = (await DB.prepare(`SELECT * FROM users ${w} ORDER BY last_seen DESC LIMIT ? OFFSET ?`).bind(...args, lim, off).all()).results || [];
    const counts = await DB.prepare(`SELECT COUNT(*) total, SUM(plan != 'free' AND (plan = 'lifetime' OR plan_until > ?)) paid, SUM(blocked) blocked,
      SUM(plan NOT IN ('free','lifetime') AND plan_until > ? AND plan_until < ?) expiring FROM users`).bind(t, t, t + 7 * 86400).first();
    return json(req, { ok: true, total: total.n, counts, users: rows.map(u => ({ ...publicUser(u, s), lastSeen: u.last_seen, via: u.via, blocked: u.blocked, rawPlan: u.plan, rawUntil: u.plan_until })) });
  }
  if (route === 'users/action' && req.method === 'POST') {
    const u = await DB.prepare('SELECT * FROM users WHERE id = ?').bind(Number(b.id)).first();
    if (!u) return fail(req, 404, 'User not found');
    const who = u.email || (u.wallet ? u.wallet.slice(0, 4) + '…' + u.wallet.slice(-4) : '#' + u.id);
    if (b.action === 'give') {
      const p = PLANS[b.plan];
      if (!p) return fail(req, 400, 'Pick a plan');
      const until = b.plan === 'lifetime' ? 0 : t + p.days * 86400;
      await DB.prepare('UPDATE users SET plan = ?, plan_until = ? WHERE id = ?').bind(b.plan, until, u.id).run();
      await logEvent(env, 'info', 'users', `Gave ${p.name} to ${who}`);
    } else if (b.action === 'extend') {
      const days = Math.round(Number(b.days));
      if (!(days > 0 && days <= 3650)) return fail(req, 400, 'Enter days between 1 and 3650');
      if (u.plan === 'lifetime') return fail(req, 400, 'This user already has lifetime');
      const base = planActive(u) ? u.plan_until : t, plan = planActive(u) ? u.plan : 'm1';
      await DB.prepare('UPDATE users SET plan = ?, plan_until = ? WHERE id = ?').bind(plan, base + days * 86400, u.id).run();
      await logEvent(env, 'info', 'users', `Extended ${who} by ${days} days`);
    } else if (b.action === 'free') {
      await DB.prepare("UPDATE users SET plan = 'free', plan_until = 0 WHERE id = ?").bind(u.id).run();
      await logEvent(env, 'warn', 'users', `Moved ${who} to Free`);
    } else if (b.action === 'block' || b.action === 'unblock') {
      if (b.action === 'block' && isOwner(u, s)) return fail(req, 400, "You can't block an owner account");
      await DB.prepare('UPDATE users SET blocked = ? WHERE id = ?').bind(b.action === 'block' ? 1 : 0, u.id).run();
      if (b.action === 'block') await DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id).run();
      await logEvent(env, 'warn', 'users', `${b.action === 'block' ? 'Blocked' : 'Unblocked'} ${who}`);
    } else return fail(req, 400, 'Unknown action');
    return json(req, { ok: true });
  }

  // ---- traffic ----
  if (route === 'traffic') {
    const days = Math.min(90, Math.max(1, Number(q.get('days')) || 7));
    const from = dayOf(t - (days - 1) * 86400), prevFrom = dayOf(t - (2 * days - 1) * 86400), fromTs = Date.parse(from) / 1000;
    const top = col => `SELECT ${col} k, COUNT(DISTINCT day || vid) n FROM hits WHERE day >= ? GROUP BY ${col} ORDER BY n DESC LIMIT 6`;
    const Q = [
      ['uniq', 'SELECT COUNT(DISTINCT day || vid) n FROM hits WHERE day >= ?', from], ['uniqPrev', 'SELECT COUNT(DISTINCT day || vid) n FROM hits WHERE day >= ? AND day < ?', prevFrom, from],
      ['views', 'SELECT COUNT(*) n FROM hits WHERE day >= ?', from],
      ['visits', 'SELECT COUNT(*) v, SUM(c = 1) b, SUM(d) d FROM (SELECT COUNT(*) c, MAX(ts) - MIN(ts) d FROM hits WHERE day >= ? GROUP BY day, vid)', from],
      ['perDay', 'SELECT day, COUNT(DISTINCT vid) u, COUNT(*) v FROM hits WHERE day >= ? GROUP BY day ORDER BY day', from],
      ['sources', top("CASE WHEN ref = '' THEN 'Direct' ELSE ref END"), from], ['countries', top('country'), from], ['devices', top('device'), from], ['pages', top('path'), from],
      ['inst', 'SELECT COUNT(DISTINCT day || vid) n FROM hits WHERE day >= ? AND inst = 1', from], ['live', 'SELECT COUNT(DISTINCT vid) n FROM hits WHERE ts > ?', t - 300],
      ['signups', 'SELECT COUNT(*) n FROM users WHERE created >= ?', fromTs], ['paid', "SELECT COUNT(*) n FROM users WHERE created >= ? AND plan != 'free' AND (plan = 'lifetime' OR plan_until > ?)", fromTs, t]];
    const res = await DB.batch(Q.map(([, sql, ...a]) => DB.prepare(sql).bind(...a)));
    const R = {}; Q.forEach(([k], i) => { R[k] = res[i].results || []; });
    const n = k => (R[k][0] && R[k][0].n) || 0, V = R.visits[0] || {}, uniq = n('uniq');
    return json(req, { ok: true, traffic: { days, uniq, uniqPrev: n('uniqPrev'), views: n('views'), bounce: V.v ? Math.round(100 * (V.b || 0) / V.v) : 0, time: V.v ? Math.round((V.d || 0) / V.v) : 0,
      live: n('live'), perDay: R.perDay, sources: R.sources, countries: R.countries, devices: R.devices, pages: R.pages,
      installed: uniq ? Math.round(100 * n('inst') / uniq) : 0, funnel: { visited: uniq, signedUp: n('signups'), paid: n('paid') } } });
  }

  return fail(req, 404, 'Not found');
}
