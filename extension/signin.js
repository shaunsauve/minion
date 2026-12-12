/* Minion per-site signed-in checks (docs/specs/minion-plugins.md BR4-BR6). One function per sites.json host.
   Each runs INSIDE the page (chrome.scripting.executeScript serialises it), so it must not use anything outside its own body.
   It reads only what a person sees: whether the site's own sign-in button is on screen, or its own account menu. It never reads cookies,
   storage, tokens, request bodies or links' targets, and it returns only {signedIn: true | false, name?: string} or null when the page does
   not say (still loading, a challenge page). `name` is the visible text of the account control; background.js drops it unless the operator
   turned on "Show names", and drops it whole if it holds an @.
   UNVERIFIED (BR6): none of these selectors has been checked against the live sites. The first job of the build is to open each site signed in
   and signed out in a real browser and correct them. A wrong selector fails safe: the function returns null and nothing is sent.
   See also:
     extension/background.js - runs these (checkSignin) and filters what they return.
     tray/plugins/browser/signin.test.mjs - runs each against fixture DOM. */
"use strict";

var SIGNIN = {
  // UNVERIFIED. Signed out: a visible "Log in" control and no account menu. Signed in: the account menu button.
  "claude.ai": function () {
    var menu = document.querySelector('[data-testid="user-menu-button"]');
    if (menu) return { signedIn: true, name: String(menu.textContent || "") };
    var all = document.querySelectorAll("a, button");
    for (var i = 0; i < all.length; i++) {
      if (/^\s*(log in|sign in|continue with (google|email))\s*$/i.test(String(all[i].textContent || ""))) return { signedIn: false };
    }
    return null;
  },

  // UNVERIFIED. ChatGPT marks its own buttons with data-testid: login-button when signed out, profile-button when signed in.
  "chatgpt.com": function () {
    var menu = document.querySelector('[data-testid="profile-button"]');
    if (menu) return { signedIn: true, name: String(menu.textContent || "") };
    if (document.querySelector('[data-testid="login-button"]')) return { signedIn: false };
    return null;
  },

  // UNVERIFIED. Signed out: a sign-in or sign-up link; signed in: an account button with an aria-label naming the account menu.
  "grok.com": function () {
    var menu = document.querySelector('button[aria-label="Account"], [data-testid="account-menu"]');
    if (menu) return { signedIn: true, name: String(menu.textContent || "") };
    var all = document.querySelectorAll("a, button");
    for (var i = 0; i < all.length; i++) {
      if (/^\s*(sign in|sign up|log in)\s*$/i.test(String(all[i].textContent || ""))) return { signedIn: false };
    }
    return null;
  },

  // UNVERIFIED. Google's account chip carries the account's address in its aria-label, so this check never reads it and never returns a name:
  // it only asks whether the chip is there (signed in) or a visible "Sign in" link is (signed out).
  "gemini.google.com": function () {
    if (document.querySelector('a[href*="accounts.google.com/SignOutOptions"]')) return { signedIn: true };
    var all = document.querySelectorAll("a, button");
    for (var i = 0; i < all.length; i++) {
      if (/^\s*sign in\s*$/i.test(String(all[i].textContent || ""))) return { signedIn: false };
    }
    return null;
  }
};
