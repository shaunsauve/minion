/* Minion per-site signed-in checks. One function per sites.json host.
   Each runs INSIDE the page (scripting.executeScript serialises it), so it must not use anything outside its own body.
   It reads only what a person sees. Never cookies, storage, tokens, request bodies or link targets.
   Returns {signedIn: true | false, name?: string} or null when the page does not say.
   See also:
     lib/background.js — runs these (checkSignin) and filters what they return. */
"use strict";

var SIGNIN = {
  "claude.ai": function () {
    var menu = document.querySelector('[data-testid="user-menu-button"]');
    if (menu) return { signedIn: true, name: String(menu.textContent || "") };
    var all = document.querySelectorAll("a, button");
    for (var i = 0; i < all.length; i++) {
      if (/^\s*(log in|sign in|continue with (google|email))\s*$/i.test(String(all[i].textContent || ""))) return { signedIn: false };
    }
    return null;
  },

  "chatgpt.com": function () {
    var menu = document.querySelector('[data-testid="profile-button"]');
    if (menu) return { signedIn: true, name: String(menu.textContent || "") };
    if (document.querySelector('[data-testid="login-button"]')) return { signedIn: false };
    return null;
  },

  "grok.com": function () {
    var menu = document.querySelector('button[aria-label="Account"], [data-testid="account-menu"]');
    if (menu) return { signedIn: true, name: String(menu.textContent || "") };
    var all = document.querySelectorAll("a, button");
    for (var i = 0; i < all.length; i++) {
      if (/^\s*(sign in|sign up|log in)\s*$/i.test(String(all[i].textContent || ""))) return { signedIn: false };
    }
    return null;
  },

  "gemini.google.com": function () {
    if (document.querySelector('a[href*="accounts.google.com/SignOutOptions"]')) return { signedIn: true };
    var all = document.querySelectorAll("a, button");
    for (var i = 0; i < all.length; i++) {
      if (/^\s*sign in\s*$/i.test(String(all[i].textContent || ""))) return { signedIn: false };
    }
    return null;
  }
};
