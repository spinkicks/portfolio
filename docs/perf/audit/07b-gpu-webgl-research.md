> Audit report, written 2026-12-10 against commit `90af88a`. Read-only code audit by an Opus agent. Findings are from reading the code unless a measurement is stated. Corrections and conflicts between reports are listed in [README.md](README.md).

## Report: software WebGL detection, browser throttling, and adaptive quality (web research, 2026-12-10)

The most useful points:
1. **No GPU now often means no WebGL at all in Chrome.** Desktop Chromium no longer reliably falls back to software rendering, so the site needs a "no WebGL" path as well as a slow-GPU path.
2. **A software renderer is easy to spot.** Match these substrings in the renderer string: `SwiftShader`, `Basic Render Driver`, `llvmpipe`.
3. **Privacy browsers hide the GPU.** Firefox's resistFingerprinting returns "Mozilla", Brave returns a generic string, and Safari always says "Apple GPU". So on those browsers only measured frame times can tell a weak GPU apart.
4. **The Opera lag is more likely GX Control's CPU limiter or a battery saver than a WebGL bug.** I found nothing specific to OffscreenCanvas.

### A. What happens when hardware acceleration is off

**Chrome, Edge and other Chromium browsers**

*Timeline*
- Automatic fallback to SwiftShader (Chrome's built-in software renderer for WebGL) has been deprecated since Chrome 130. Chrome shows a console warning while it is used, and `--enable-unsafe-swiftshader` removes the warning. Source: https://chromium.googlesource.com/chromium/src/+/main/docs/gpu/swiftshader.md (no date on the page).
- The Intent to Remove listed Desktop 137. Experimental support for WARP (Microsoft's software renderer) started in M137. In M139, gradual experiments began that remove SwiftShader on macOS and Linux and replace it with WARP on Windows. Source: blink-dev thread, Sept 2–3, 2025, https://mail-archive.com/blink-dev@chromium.org/msg14549.html and https://groups.google.com/a/chromium.org/g/blink-dev/c/yhFguWS_3pM
- Whether that rollout has reached 100% by Dec 2026 is **unconfirmed**.

*Behaviour by platform*
- **Windows:** WARP is the software path. With no WARP, there is no software WebGL (same Sept 2025 thread).
- **Linux:** No default software fallback is planned, and llvmpipe is blocked (same thread).
- **Mobile:** Not affected (Feb 2025 intent thread).
- **Opt back in:** SwiftShader stays available through `--enable-unsafe-swiftshader` or the `EnableUnsafeSwiftShader` policy, and there are no plans to remove it.
- **Edge:** Has the same policy. Microsoft's policy doc says that without it, WebGL context creation "can fail" on machines without hardware acceleration. Source: https://learn.microsoft.com/en-ca/DeployEdge/microsoft-edge-policies/enableunsafeswiftshader (no date seen).

So the result today is either `getContext()` returning null, or WARP or SwiftShader running at a few FPS.

*Renderer strings*
- SwiftShader: `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver-5.0.0)`. Source: https://chromium.googlesource.com/angle/angle/+/HEAD/scripts/extension_data/swiftshader_linux.json
- WARP: `ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)`. Sources: https://web3dsurvey.com/webgl/vendors/Google%20Inc.%20(Microsoft) and ANGLE's RendererTest.cpp, which matches "microsoft basic render".
- The same WARP string also appears when a broken driver update makes Windows drop to the Basic Render Driver. Source: Brave community report, https://community.brave.app/t/rtx-3080-incorrectly-falling-back-to-microsoft-basic-render-driver-after-nvidia-driver-update-webgl-completely-broken/647498.md (date **unconfirmed**).

*`failIfMajorPerformanceCaveat`*
- It was added to Chromium precisely so apps like Google Maps could refuse SwiftShader. Source: https://groups.google.com/a/chromium.org/g/blink-dev/c/Ty_y2WqA8z0
- Firefox 83+ also fails creation with "Compositor is not hardware-accelerated". Source: https://bugzilla.mozilla.org/show_bug.cgi?id=1678652 (2020).
- Whether Chrome honours it for WARP: **unconfirmed**.
- Safari's behaviour: **unconfirmed**.

**Firefox**
- `WEBGL_debug_renderer_info` was deprecated with a console warning in FF 92, and `RENDERER` now returns a sanitized string. Sources: https://bugzilla.mozilla.org/show_bug.cgi?id=1722782 and bug 1722113.
- The sanitizer maps strings to buckets that end in ", or similar". Source: https://searchfox.org/firefox-main/source/dom/canvas/gtest/TestSanitizeRenderer.cpp. Examples:
  - "llvmpipe (LLVM …)" becomes "llvmpipe, or similar"
  - The Basic Render Driver string is kept, followed by ", or similar"
  - An RTX 3070 becomes "…GeForce GTX 980…, or similar"
- With `privacy.resistFingerprinting` on, the extension is disabled and vendor/renderer read "Mozilla". Sources: MDN, modified 2026-10-30, https://developer.mozilla.org/en-US/docs/Web/API/WEBGL_debug_renderer_info and https://bugzilla.mozilla.org/show_bug.cgi?id=1966860
- The hardware acceleration checkbox is on by default and is hidden when the driver is incompatible. Source: https://support.mozilla.org/en-US/kb/performance-settings
- Exact WebGL behaviour when the driver is blocklisted: **unconfirmed**.

**Brave**
- Replaces the WebGL vendor and renderer with one generic string shared by all users, and empties WebGPU adapter info (vendor, architecture, device). Source: Aug 13, 2026, https://brave.com/privacy-updates/38-webgl-webgpu-fingerprinting-protections
- The exact string is **unconfirmed**.

**Safari**
- Since late 2018 / iOS 12.2, WebKit returns a constant "Apple GPU". Sources: https://bugs.webkit.org/show_bug.cgi?id=191393 and https://51degrees.com/blog/apple-ios-122-degrades-device-detection-accuracy
- detect-gpu works around this with a "magic pixel" render test, which has had matching bugs. Source: https://lightrun.com/answers/pmndrs-detect-gpu-ios-detection-broken

**Telling the cases apart in page JS** (heuristic built from the sources above)

| Case | Signal |
|---|---|
| HW acceleration off, or GPU driver crashed | Null context with `failIfMajorPerformanceCaveat:true` but not without it, or a renderer containing SwiftShader / Basic Render Driver / llvmpipe |
| WebGL blocked entirely (Chrome after the fallback removal, or a blocklisted driver) | Null context even without the caveat flag |
| Privacy masking | Renderer equals "Mozilla", or the unmasked extension is missing while WebGL works fine. You cannot tell GPU strength here, so measure frame times |
| Weak GPU | Real hardware string plus a low benchmark tier or poor measured frame times |

**Other APIs**
- No `chrome://gpu`-like data is exposed to web pages.
- WebGPU `adapter.info.isFallbackAdapter` arrived in Chrome 136 but is always false, because Chrome ships no fallback adapters. Source: Apr 23, 2025, https://developer.chrome.com/blog/new-in-webgpu-136. It is not useful for detection.

### B. Opera / Opera GX

- **GX Control** (https://www.opera.com/gx/features/gx-control, no date) has:
  - a RAM limiter with a "Hard limit" option that drops non-active tabs
  - CPU control that throttles background tabs
  - a network bandwidth limiter
  - Hot Tabs Killer
  - Defaults are not listed (**unconfirmed**).
- **CPU limiter:** Press reports 25/50/75/100% presets. Source: https://www.pcgamer.com/operas-new-gaming-browser-lets-you-set-limits-on-cpu-and-ram-usage
  - Forum users report stutter with the limiter on, and claim it works by reducing CPU affinity (fewer cores). That claim is **unconfirmed by Opera**. Source: https://forums.opera.com/post/251352
  - A worker-heavy page on a capped GX could plausibly lag. That is an inference, not a documented behaviour.
- **Opera Battery Saver:** Caps frame rate at 30fps, reschedules JS timers, reduces background tab activity and pauses theme animations. Source: May 12, 2016, https://blogs.opera.com/desktop/?p=2094. Whether the current version behaves the same is **unconfirmed**.
- **Hardware acceleration setting:** opera://settings/system, labelled "Use graphics acceleration when available", then relaunch. Diagnostics at opera://gpu. Sources: https://forums.opera.com/topic/72080/how-do-i-turn-off-hardware-acceleration and windowsreport.com.
- **Not found:** an official help.opera.com page, a statement of the default (assumed on, as in Chromium: **unconfirmed**), any GX "force dark page" performance impact, and any OffscreenCanvas-specific issue in Opera.

### C. Mobile

**Safari / iOS**
- OffscreenCanvas shipped 2D-only in 16.4. WebGL in OffscreenCanvas came with Safari 17.0, with reports that macOS Ventura's 17.1 still lacked it. Sources: https://bugs.webkit.org/show_bug.cgi?id=183720 and bug 253431.
- WebGL inside nested (sub-)workers was fixed in Jan 2024. Source: https://bugs.webkit.org/show_bug.cgi?id=266825
- **WebGL context limit:** 16 active contexts in Chrome, Edge and Safari, after which the oldest is lost with "too many active WebGL contexts". Firefox allows far more (300, later 1000). This comes from a Mozilla bug and is not officially documented. Sources: https://bugzilla.mozilla.org/show_bug.cgi?id=1421481 and the WebKit commit "Creating a large number of WebGL contexts should recycle older contexts".
- **Total canvas memory:** 384MB on iOS 15. Other reported values are 224MB on iOS 12 and 576MB on an iPad, varying by device. Source: https://www.pqina.nl/blog/total-canvas-memory-use-exceeds-the-maximum-limit/
- **Memory kills:** The WebContent soft limit is about 1.5GB on iPhone. A WebGL-heavy page can be killed and auto-reloaded in a loop ("A problem repeatedly occurred"), with no OOM error reaching JS. Sources: https://bugs.webkit.org/show_bug.cgi?id=279637 and bug 300782 (Oct 2025).
- **Low Power Mode:** rAF is intentionally limited to 30fps. Source: https://bugs.webkit.org/show_bug.cgi?id=215745
- **120Hz:** ProMotion rAF is behind the "Prefer Page Rendering Updates near 60fps" flag, which is still on by default (so pages run at about 60fps).
  - Fixed on iPhone in iOS 18 / 26 when the flag is turned off.
  - WKWebView is reportedly unaffected by the flag.
  - Sources: https://bugs.webkit.org/show_bug.cgi?id=173434, bug 294338 and https://heise.de/-11174983

**Chrome (desktop and Android)**
- Energy Saver (Chrome 108+) lowers the display refresh rate, so rAF loops that assume a fixed 16.67ms per frame run at half speed. Source: https://developer.chrome.com/blog/memory-and-energy-saver-mode
- An Android battery-saver 30fps rAF cap: **unconfirmed**.
- Mali GPU blocklists: **unconfirmed**.

**In-app browsers**
- On iOS they use WKWebView. On Android they use Android System WebView, except Facebook, which bundles its own engine. Sources: https://frontendmasters.com/blog/the-pitfalls-of-in-app-browsers/ and https://www.theregister.com/2024/03/27/inapp_browsers/
- Specific behaviour for Instagram, X, Discord and LinkedIn on Android: **unconfirmed**.

### D. Runtime adaptive quality

**drei `PerformanceMonitor`** (https://drei.docs.pmnd.rs/performances/performance-monitor)

| Prop | Default / meaning |
|---|---|
| `ms` | 250 (averaging window) |
| `iterations` | 10 |
| `threshold` | 0.75 |
| `bounds` | `refreshrate > 90 ? [50,90] : [50,60]` (the gap is the no-change zone) |
| `flipflops` | Infinity; when exhausted, `onFallback` fires and the monitor stops |
| `factor` | 0.5 |
| `step` | 0.1 |
| Callbacks | `onIncline`, `onDecline`, `onChange`, `onFallback` |

**react-three-fiber regression API**
- `<Canvas performance={{current, min, max, debounce}}>` together with `state.performance.regress()` and `setDpr(devicePixelRatio * current)`.
- Calling `regress()` alone does nothing; the app must react to `current`.
- Source: https://r3f.docs.pmnd.rs/advanced/scaling-performance
- AdaptiveDpr details were not fetched.

**detect-gpu** (https://github.com/pmndrs/detect-gpu)
- Tiers 0–3 using fps thresholds `[0, 15, 30, 60]`. Tier 0 means no WebGL, blocklisted, or under 15fps.
- `type` is one of BENCHMARK / FALLBACK / BLOCKLISTED / WEBGL_UNSUPPORTED / BENCHMARK_FETCH_FAILED.
- Data comes from gfxbench, which "stopped updating in December 2025". It loads from UNPKG by default and can be self-hosted with `benchmarksURL`.

**Frame timing inside workers**
- `DedicatedWorkerGlobalScope.requestAnimationFrame` is Baseline since Mar 2023 and pauses in hidden tabs. Source: MDN, modified Sept 25, 2025, https://developer.mozilla.org/en-US/docs/Web/API/DedicatedWorkerGlobalScope/requestAnimationFrame. Measure with rAF timestamp deltas and an EMA in each worker, and report back via `postMessage`.
- **GPU timer queries (`EXT_disjoint_timer_query_webgl2`):** not in Firefox (bug 1328882 still open) or iOS Safari (caniuse). Chrome's status conflicts between sources (**unconfirmed**). Do not rely on it. Source: https://caniuse.com/mdn-api_ext_disjoint_timer_query_webgl2
- **Long Animation Frames (LoAF) API:** Chrome and Edge 123+, not in Firefox or Safari, 50ms threshold. Source: https://developer.chrome.com/docs/web-platform/long-animation-frames. It covers main-thread frames only; exposure in workers is **unconfirmed** (I believe it is Window-only).

Not researched (no time): Babylon.js SceneOptimizer, and Unity/Unreal-style dynamic resolution.

### E. Turning hardware acceleration back on

- **Chrome:** Settings > System > "Use graphics acceleration when available", or go to `chrome://settings/system`, then Relaunch. Check the result at `chrome://gpu`. Sources are third-party guides (howtogeek, pureinfotech); I could not confirm the official support.google.com wording.
- **Edge:** Settings > System and performance > "Use graphics acceleration when available", then restart (`edge://settings/system`). An admin policy (`HardwareAccelerationModeEnabled`) can force it off. Sources: https://learn.microsoft.com/en-us/deployedge/microsoft-edge-browser-policies/hardwareaccelerationmodeenabled and a TeamViewer guide.
- **Opera and Opera GX:** `opera://settings/system` (Settings > Advanced > System), "Use graphics acceleration when available", then Relaunch. The older label was "hardware acceleration".
- **Firefox:** Settings > General > Performance. Uncheck "Use recommended performance settings", then check "Use hardware acceleration when available", then restart. These settings are not available on Android or iOS. Source: https://support.mozilla.org/en-US/kb/performance-settings
- **Safari:** There is no toggle. Equivalents I believe apply but did not verify:
  - Turn off Low Power Mode on iOS/macOS.
  - Optionally Develop > Feature Flags (iOS: Settings > Apps > Safari > Advanced > Feature Flags) to turn off "Prefer Page Rendering Updates near 60fps".
  - The macOS path is **unconfirmed**.