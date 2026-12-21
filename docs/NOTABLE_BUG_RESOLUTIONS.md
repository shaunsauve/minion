# Notable bug resolutions

## 2026-12-12 — Right-click paste menu closed by the button coming up

**Symptom.** Right-click on the sign-in code field showed no Cut / Copy / Paste menu. Ctrl+V in the field was already fine. The field is a normal `<input>`.

**Wrong first theory.** `menu.popup()` was failing, or the menu was a native `#32768` window. `popup()` returns in about 50ms without throwing, and no `#32768` appears. The menu is an untitled `Chrome_WidgetWin_1` (about 180×274). A 15ms click left that window up with Paste on it, so a short probe looked green.

**Cause.** Electron emits `context-menu` while the right button is still down, and draws nothing unless the app opens a menu. Opening it then means the button-up that ends a normal click closes the menu. A 120ms hold, which is a real click, reproduced the miss. A 15ms hold did not.

**Fix.** `tray/main.mjs` remembers `editFlags` from `context-menu` and calls `menu.popup` only after the page has seen the right button come up. The same menu is on every text field, including the account name.

**How to tell next time.** Hold the right button for about 250ms on an editable field, then `CopyFromScreen` the region. Paste has to be visible after the button is up. Do not treat `popup()` returning, or `FindWindow("#32768")`, as the menu.

## 2026-12-12 — Hub pipe DACL granted Everyone

**Symptom.** After listen, a security query of `\\.\pipe\minion-<hash>` listed allow ACEs for SYSTEM, Administrators, the current user, Everyone (`S-1-1-0`, mask `120089`), and ANONYMOUS LOGON (`S-1-5-7`, mask `120089`).

**Wrong first theory.** A null `CreateNamedPipe` descriptor was treated as the process token default DACL, the same shape as mode `0600`. `chmod` on the pipe succeeds and changes nothing. The token default DACL is not this path: the kernel's pipe default also grants Everyone and Anonymous read.

**Cause.** libuv creates each instance with a null descriptor and `WRITE_DAC`. Listen queues several instances. Accept moves the connected instance to the client and creates a replacement with a null descriptor again. Opening the pipe with `CreateFile` to set a DACL consumes an instance and leaves the replacement public.

**Fix.** `restrictHubPipe` compiles a 64-bit helper with `csc /platform:x64` (AnyCPU misreads `SystemExtendedHandleInformation`). It duplicates this process's handles, keeps the named-pipe handles for this hub name that have `WRITE_DAC`, and replaces the DACL with a protected allow for SYSTEM, Administrators, and the current user (`FILE_ALL_ACCESS`, no deny). `claimHub` runs it after listen, and again on every connection, because that is when the replacement exists. Zero tightened handles fails the listen.

**How to tell next time.** `CreateFile` with `READ_CONTROL`, then `GetSecurityInfo` on that kernel object. The DACL must not contain `S-1-1-0` or `S-1-5-7`. Query again after a second connection: the replacement is born public unless the connection path tightens it too.
