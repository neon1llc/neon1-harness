// src/jar.mjs - A small cookie jar that speaks Set-Cookie on the way in and Playwright storageState on the way out.


/** Cookies for one host, keyed by name and path */
export class Jar {
  constructor(host) {
    this.host = host;
    this.cookies = new Map();
  }

  /** Takes every Set-Cookie from a response; Max-Age=0 removes one */
  take(res) {
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const [pair, ...attrs] = line.split(";").map((s) => s.trim());
      const i = pair.indexOf("=");
      const c = { name: pair.slice(0, i), value: pair.slice(i + 1), domain: this.host, path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" };
      for (const a of attrs) {
        const [k, v = ""] = a.split("=");
        const key = k.toLowerCase();
        if (key === "path") c.path = v;
        else if (key === "max-age") c.expires = Number(v) <= 0 ? 0 : Math.floor(Date.now() / 1000) + Number(v);
        else if (key === "httponly") c.httpOnly = true;
        else if (key === "secure") c.secure = true;
        else if (key === "samesite") c.sameSite = v[0].toUpperCase() + v.slice(1).toLowerCase();
      }
      const id = `${c.name}|${c.path}`;
      if (c.expires === 0) this.cookies.delete(id);
      else this.cookies.set(id, c);
    }
  }

  /** The Cookie header a request to this path would carry */
  header(path) {
    return [...this.cookies.values()].filter((c) => path.startsWith(c.path)).map((c) => `${c.name}=${c.value}`).join("; ");
  }

  /** Playwright's storageState shape */
  state() {
    return { cookies: [...this.cookies.values()], origins: [] };
  }
}
