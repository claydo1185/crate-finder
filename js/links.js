// Links that open another app. On an iPhone, a web address opened in a new window puts a browser
// screen over Crate Finder, jumps to the app from there, and leaves that screen blank for you to close
// (WebKit bug 199029). The app's own kind of link (spotify:…, youtube://…) goes straight to it.

/**
 * The app link for a Spotify or YouTube web address: {url, app}, or null when there isn't one.
 * appLink("https://open.spotify.com/track/abc") -> {url: "spotify:track:abc", app: "Spotify"}
 */
export function appLink(href) {
  let u;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  if (u.hostname === "open.spotify.com") {
    const m = /^\/(track|album|artist|playlist|search)\/([^/]+)\/?$/.exec(u.pathname);
    return m ? { url: `spotify:${m[1]}:${m[2]}`, app: "Spotify" } : null;
  }
  if (u.hostname === "www.youtube.com" && /^\/(watch|results)$/.test(u.pathname)) {
    return { url: `youtube://www.youtube.com${u.pathname}${u.search}`, app: "YouTube" };
  }
  return null;
}
