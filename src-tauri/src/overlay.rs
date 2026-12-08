use adb_screen_core::{overlay_window_label, percent_encode_query};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Manager};

/// Stop an active titlebar overlay tracker thread and destroy its secondary WebviewWindow.
pub fn stop_overlay(app: &AppHandle, stop_flag: &AtomicBool, session_id: &str) {
    stop_flag.store(true, Ordering::SeqCst);
    let label = overlay_window_label(session_id);
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.destroy();
    }
}

/// Spawn the native titlebar telemetry overlay controller for a running `scrcpy.exe` session.
/// On Windows, discovers the session's top-level `scrcpy` window, creates a click-through
/// transparent WebviewWindow, and tracks move/resize/minimize/Z-order in real time.
pub fn spawn_titlebar_overlay(
    app: AppHandle,
    session_id: String,
    scrcpy_pid: u32,
    fallback_title: String,
    stop_flag: Arc<AtomicBool>,
) {
    #[cfg(windows)]
    {
        win32::spawn_tracker(app, session_id, scrcpy_pid, fallback_title, stop_flag);
    }

    #[cfg(not(windows))]
    {
        let _ = (app, session_id, scrcpy_pid, fallback_title, stop_flag);
    }
}

#[cfg(windows)]
mod win32 {
    use super::{overlay_window_label, percent_encode_query};
    use adb_screen_core::{
        compute_titlebar_overlay_placement, OverlayPlacement, WindowFrameInput,
    };
    use std::cell::RefCell;
    use std::ffi::c_void;
    use std::ptr::null_mut;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;
    use std::thread;
    use std::time::{Duration, Instant};
    use tauri::{AppHandle, WebviewUrl, WebviewWindowBuilder};

    type Hwnd = *mut c_void;
    type HWinEventHook = *mut c_void;
    type EnumWindowsProc = unsafe extern "system" fn(Hwnd, isize) -> i32;
    type WinEventProc =
        unsafe extern "system" fn(HWinEventHook, u32, Hwnd, i32, i32, u32, u32);

    const GWL_EXSTYLE: i32 = -20;
    const WS_EX_TOPMOST: isize = 0x0000_0008;
    const WS_EX_TOOLWINDOW: isize = 0x0000_0080;
    const WS_EX_APPWINDOW: isize = 0x0004_0000;
    const WS_EX_NOACTIVATE: isize = 0x0800_0000;

    const GW_HWNDPREV: u32 = 3;
    const GW_OWNER: u32 = 4;

    const DWMWA_EXTENDED_FRAME_BOUNDS: u32 = 9;

    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_SHOWWINDOW: u32 = 0x0040;
    const SWP_HIDEWINDOW: u32 = 0x0080;
    const SWP_ASYNCWINDOWPOS: u32 = 0x4000;

    const EVENT_SYSTEM_FOREGROUND: u32 = 0x0003;
    const EVENT_SYSTEM_MOVESIZESTART: u32 = 0x000A;
    const EVENT_SYSTEM_MINIMIZEEND: u32 = 0x0017;
    const EVENT_OBJECT_DESTROY: u32 = 0x8001;
    const EVENT_OBJECT_SHOW: u32 = 0x8002;
    const EVENT_OBJECT_HIDE: u32 = 0x8003;
    const EVENT_OBJECT_LOCATIONCHANGE: u32 = 0x800B;
    const OBJID_WINDOW: i32 = 0;

    const WINEVENT_OUTOFCONTEXT: u32 = 0x0000;
    const WINEVENT_SKIPOWNPROCESS: u32 = 0x0002;
    const QS_ALLINPUT: u32 = 0x04FF;
    const PM_REMOVE: u32 = 0x0001;

    #[repr(C)]
    #[derive(Default, Clone, Copy)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[repr(C)]
    #[derive(Default, Clone, Copy)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    #[derive(Default, Clone, Copy)]
    struct Msg {
        hwnd: Hwnd,
        message: u32,
        w_param: usize,
        l_param: isize,
        time: u32,
        pt: Point,
    }

    #[link(name = "user32")]
    extern "system" {
        fn EnumWindows(lp_enum_func: EnumWindowsProc, l_param: isize) -> i32;
        fn GetWindowThreadProcessId(hwnd: Hwnd, process_id: *mut u32) -> u32;
        fn IsWindow(hwnd: Hwnd) -> i32;
        fn IsWindowVisible(hwnd: Hwnd) -> i32;
        fn IsIconic(hwnd: Hwnd) -> i32;
        fn GetWindow(hwnd: Hwnd, cmd: u32) -> Hwnd;
        fn GetWindowRect(hwnd: Hwnd, rect: *mut Rect) -> i32;
        fn ClientToScreen(hwnd: Hwnd, point: *mut Point) -> i32;
        fn GetWindowTextW(hwnd: Hwnd, buffer: *mut u16, max_count: i32) -> i32;
        fn GetWindowLongPtrW(hwnd: Hwnd, index: i32) -> isize;
        fn SetWindowLongPtrW(hwnd: Hwnd, index: i32, new_long: isize) -> isize;
        fn SetWindowPos(
            hwnd: Hwnd,
            insert_after: Hwnd,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
        fn GetDpiForWindow(hwnd: Hwnd) -> u32;
        fn SetWinEventHook(
            event_min: u32,
            event_max: u32,
            hmod_proc: *mut c_void,
            proc_fn: WinEventProc,
            process_id: u32,
            thread_id: u32,
            flags: u32,
        ) -> HWinEventHook;
        fn UnhookWinEvent(hook: HWinEventHook) -> i32;
        fn MsgWaitForMultipleObjects(
            count: u32,
            handles: *const *mut c_void,
            wait_all: i32,
            milliseconds: u32,
            wake_mask: u32,
        ) -> u32;
        fn PeekMessageW(
            msg: *mut Msg,
            hwnd: Hwnd,
            msg_filter_min: u32,
            msg_filter_max: u32,
            remove_msg: u32,
        ) -> i32;
        fn TranslateMessage(msg: *const Msg) -> i32;
        fn DispatchMessageW(msg: *const Msg) -> isize;
    }

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmGetWindowAttribute(
            hwnd: Hwnd,
            attribute: u32,
            pv_attribute: *mut c_void,
            cb_attribute: u32,
        ) -> i32;
    }

    struct EnumSearch {
        target_pid: u32,
        found: Hwnd,
    }

    unsafe extern "system" fn enum_windows_cb(hwnd: Hwnd, l_param: isize) -> i32 {
        let search = &mut *(l_param as *mut EnumSearch);
        let mut win_pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut win_pid);
        if win_pid != search.target_pid {
            return 1;
        }
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        if !GetWindow(hwnd, GW_OWNER).is_null() {
            return 1;
        }
        let mut rect = Rect::default();
        if GetWindowRect(hwnd, &mut rect) == 0
            || rect.right <= rect.left
            || rect.bottom <= rect.top
        {
            return 1;
        }
        search.found = hwnd;
        0
    }

    fn find_scrcpy_main_hwnd(pid: u32) -> Option<Hwnd> {
        let mut search = EnumSearch {
            target_pid: pid,
            found: null_mut(),
        };
        unsafe {
            EnumWindows(enum_windows_cb, (&mut search as *mut EnumSearch) as isize);
        }
        if search.found.is_null() {
            None
        } else {
            Some(search.found)
        }
    }

    fn read_window_title(hwnd: Hwnd, fallback: &str) -> String {
        let mut buf = [0u16; 256];
        let len = unsafe { GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
        if len > 0 {
            let text = String::from_utf16_lossy(&buf[..len as usize]);
            let trimmed = text.trim();
            if !trimmed.is_empty() {
                return trimmed.to_string();
            }
        }
        fallback.to_string()
    }

    fn is_topmost(hwnd: Hwnd) -> bool {
        if hwnd.is_null() {
            return false;
        }
        let ex_style = unsafe { GetWindowLongPtrW(hwnd, GWL_EXSTYLE) };
        (ex_style & WS_EX_TOPMOST) != 0
    }

    /// Preserve existing extended styles (including `WS_EX_TRANSPARENT | WS_EX_LAYERED`
    /// applied by `tao`'s `set_ignore_cursor_events(true)` for cross-process click-through)
    /// while enforcing `WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW` and clearing `WS_EX_APPWINDOW`.
    fn ensure_overlay_ex_style(overlay_hwnd: Hwnd) {
        unsafe {
            let ex_style = GetWindowLongPtrW(overlay_hwnd, GWL_EXSTYLE);
            let desired = (ex_style | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW) & !WS_EX_APPWINDOW;
            if desired != ex_style {
                SetWindowLongPtrW(overlay_hwnd, GWL_EXSTYLE, desired);
            }
        }
    }

    fn query_frame_input(scrcpy_hwnd: Hwnd) -> Option<WindowFrameInput> {
        unsafe {
            if IsWindow(scrcpy_hwnd) == 0 {
                return None;
            }
            let is_visible = IsWindowVisible(scrcpy_hwnd) != 0;
            let is_minimized = IsIconic(scrcpy_hwnd) != 0;

            let mut frame = Rect::default();
            let hr = DwmGetWindowAttribute(
                scrcpy_hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS,
                (&mut frame as *mut Rect) as *mut c_void,
                std::mem::size_of::<Rect>() as u32,
            );
            if (hr != 0 || frame.right <= frame.left || frame.bottom <= frame.top)
                && GetWindowRect(scrcpy_hwnd, &mut frame) == 0
            {
                return None;
            }

            let mut client_origin = Point { x: 0, y: 0 };
            if ClientToScreen(scrcpy_hwnd, &mut client_origin) == 0 {
                client_origin.y = frame.top;
            }

            let dpi = GetDpiForWindow(scrcpy_hwnd);
            Some(WindowFrameInput {
                frame_left: frame.left,
                frame_top: frame.top,
                frame_right: frame.right,
                frame_bottom: frame.bottom,
                client_top: client_origin.y,
                dpi: if dpi == 0 { 96 } else { dpi },
                is_visible,
                is_minimized,
            })
        }
    }

    struct TrackerState {
        scrcpy_hwnd: Hwnd,
        overlay_hwnd: Hwnd,
        fallback_title: String,
        last_placement: OverlayPlacement,
        destroyed: bool,
    }

    thread_local! {
        static ACTIVE_TRACKER: RefCell<Option<TrackerState>> = const { RefCell::new(None) };
    }

    fn sync_overlay_now(state: &mut TrackerState) {
        unsafe {
            if IsWindow(state.scrcpy_hwnd) == 0 || IsWindow(state.overlay_hwnd) == 0 {
                state.destroyed = true;
                return;
            }

            ensure_overlay_ex_style(state.overlay_hwnd);

            let Some(frame_input) = query_frame_input(state.scrcpy_hwnd) else {
                state.destroyed = true;
                return;
            };

            let live_title = read_window_title(state.scrcpy_hwnd, &state.fallback_title);
            let placement = compute_titlebar_overlay_placement(frame_input, &live_title);

            if !placement.visible {
                if state.last_placement.visible || IsWindowVisible(state.overlay_hwnd) != 0 {
                    SetWindowPos(
                        state.overlay_hwnd,
                        null_mut(),
                        0,
                        0,
                        0,
                        0,
                        SWP_HIDEWINDOW
                            | SWP_NOACTIVATE
                            | SWP_NOMOVE
                            | SWP_NOSIZE
                            | SWP_NOZORDER
                            | SWP_ASYNCWINDOWPOS,
                    );
                }
                state.last_placement = OverlayPlacement::HIDDEN;
                return;
            }

            let scrcpy_topmost = is_topmost(state.scrcpy_hwnd);
            let overlay_topmost = is_topmost(state.overlay_hwnd);
            let prev = GetWindow(state.scrcpy_hwnd, GW_HWNDPREV);

            let mut flags = SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_ASYNCWINDOWPOS;
            let insert_after: Hwnd = if scrcpy_topmost {
                if overlay_topmost && prev == state.overlay_hwnd {
                    flags |= SWP_NOZORDER;
                    null_mut()
                } else {
                    (-1isize) as Hwnd // HWND_TOPMOST
                }
            } else {
                // Demote if overlay was previously topmost while scrcpy is no longer topmost
                if overlay_topmost {
                    SetWindowPos(
                        state.overlay_hwnd,
                        (-2isize) as Hwnd, // HWND_NOTOPMOST
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS,
                    );
                }
                if prev == state.overlay_hwnd {
                    flags |= SWP_NOZORDER;
                    null_mut()
                } else if prev.is_null() || is_topmost(prev) {
                    null_mut() // HWND_TOP (top of non-topmost Z-band, directly above scrcpy)
                } else {
                    prev // Directly below `prev` and directly above `scrcpy_hwnd`
                }
            };

            let geom_changed = !state.last_placement.visible
                || placement != state.last_placement
                || IsWindowVisible(state.overlay_hwnd) == 0;
            let zorder_changed = (flags & SWP_NOZORDER) == 0;

            if geom_changed || zorder_changed {
                if !geom_changed {
                    flags |= SWP_NOMOVE | SWP_NOSIZE;
                }
                SetWindowPos(
                    state.overlay_hwnd,
                    insert_after,
                    placement.x,
                    placement.y,
                    placement.width,
                    placement.height,
                    flags,
                );
                state.last_placement = placement;
            }
        }
    }

    unsafe extern "system" fn win_event_callback(
        _hook: HWinEventHook,
        event: u32,
        hwnd: Hwnd,
        id_object: i32,
        _id_child: i32,
        _event_thread: u32,
        _event_time: u32,
    ) {
        ACTIVE_TRACKER.with(|cell| {
            let Ok(mut borrow) = cell.try_borrow_mut() else {
                return;
            };
            let Some(state) = borrow.as_mut() else {
                return;
            };

            match event {
                EVENT_OBJECT_DESTROY => {
                    if hwnd == state.scrcpy_hwnd && id_object == OBJID_WINDOW {
                        state.destroyed = true;
                    }
                }
                EVENT_OBJECT_LOCATIONCHANGE | EVENT_OBJECT_SHOW | EVENT_OBJECT_HIDE => {
                    if hwnd == state.scrcpy_hwnd && id_object == OBJID_WINDOW {
                        sync_overlay_now(state);
                    }
                }
                EVENT_SYSTEM_FOREGROUND => {
                    sync_overlay_now(state);
                }
                _ => {
                    if hwnd == state.scrcpy_hwnd {
                        sync_overlay_now(state);
                    }
                }
            }
        });
    }

    pub fn spawn_tracker(
        app: AppHandle,
        session_id: String,
        scrcpy_pid: u32,
        fallback_title: String,
        stop_flag: Arc<AtomicBool>,
    ) {
        let _ = thread::Builder::new()
            .name(format!("overlay-{scrcpy_pid}"))
            .spawn(move || {
                // Phase 1: Wait up to 10s for scrcpy's visible top-level window
                let deadline = Instant::now() + Duration::from_secs(10);
                let mut scrcpy_hwnd = None;
                while Instant::now() < deadline {
                    if stop_flag.load(Ordering::Relaxed) {
                        return;
                    }
                    if let Some(hwnd) = find_scrcpy_main_hwnd(scrcpy_pid) {
                        scrcpy_hwnd = Some(hwnd);
                        break;
                    }
                    thread::sleep(Duration::from_millis(100));
                }

                let Some(scrcpy_hwnd) = scrcpy_hwnd else {
                    return;
                };
                if stop_flag.load(Ordering::Relaxed) {
                    return;
                }

                // Phase 2: Create transparent, click-through overlay WebviewWindow
                let label = overlay_window_label(&session_id);
                let live_title = read_window_title(scrcpy_hwnd, &fallback_title);
                let url_str = format!(
                    "index.html?overlay={}&title={}",
                    percent_encode_query(&session_id),
                    percent_encode_query(&live_title)
                );

                let Ok(overlay_win) = WebviewWindowBuilder::new(
                    &app,
                    &label,
                    WebviewUrl::App(url_str.into()),
                )
                .title("ADB Screen Telemetry")
                .decorations(false)
                .transparent(true)
                .shadow(false)
                .skip_taskbar(true)
                .focusable(false)
                .focused(false)
                .resizable(false)
                .visible(false)
                .inner_size(260.0, 28.0)
                .build()
                else {
                    return;
                };

                let Ok(raw_hwnd) = overlay_win.hwnd() else {
                    let _ = overlay_win.destroy();
                    return;
                };
                let overlay_hwnd = raw_hwnd.0 as Hwnd;

                // Execute `set_ignore_cursor_events(true)` synchronously on tao's main UI thread
                // via a channel barrier so tao's `WindowFlags::apply_diff` completes BEFORE we
                // apply `WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW` and reveal the overlay.
                let (ready_tx, ready_rx) = std::sync::mpsc::channel();
                let win_for_setup = overlay_win.clone();
                let hwnd_addr = overlay_hwnd as isize;
                if app
                    .run_on_main_thread(move || {
                        let _ = win_for_setup.set_ignore_cursor_events(true);
                        ensure_overlay_ex_style(hwnd_addr as Hwnd);
                        let _ = ready_tx.send(());
                    })
                    .is_ok()
                {
                    let _ = ready_rx.recv_timeout(Duration::from_secs(2));
                } else {
                    let _ = overlay_win.set_ignore_cursor_events(true);
                    ensure_overlay_ex_style(overlay_hwnd);
                }

                // Phase 3: Install WinEvent hooks & pump messages on this tracker thread
                ACTIVE_TRACKER.with(|cell| {
                    *cell.borrow_mut() = Some(TrackerState {
                        scrcpy_hwnd,
                        overlay_hwnd,
                        fallback_title: live_title,
                        last_placement: OverlayPlacement::HIDDEN,
                        destroyed: false,
                    });
                });

                let hook_movesize = unsafe {
                    SetWinEventHook(
                        EVENT_SYSTEM_MOVESIZESTART,
                        EVENT_SYSTEM_MINIMIZEEND,
                        null_mut(),
                        win_event_callback,
                        scrcpy_pid,
                        0,
                        WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
                    )
                };
                let hook_object = unsafe {
                    SetWinEventHook(
                        EVENT_OBJECT_DESTROY,
                        EVENT_OBJECT_LOCATIONCHANGE,
                        null_mut(),
                        win_event_callback,
                        scrcpy_pid,
                        0,
                        WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
                    )
                };
                let hook_foreground = unsafe {
                    SetWinEventHook(
                        EVENT_SYSTEM_FOREGROUND,
                        EVENT_SYSTEM_FOREGROUND,
                        null_mut(),
                        win_event_callback,
                        0,
                        0,
                        WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
                    )
                };

                // Initial placement sync
                ACTIVE_TRACKER.with(|cell| {
                    if let Some(state) = cell.borrow_mut().as_mut() {
                        sync_overlay_now(state);
                    }
                });

                // Low-overhead Win32 message loop + 33ms periodic fallback sync
                let mut msg = Msg::default();
                while !stop_flag.load(Ordering::Relaxed) {
                    unsafe {
                        MsgWaitForMultipleObjects(0, std::ptr::null(), 0, 33, QS_ALLINPUT);
                        while PeekMessageW(&mut msg, null_mut(), 0, 0, PM_REMOVE) != 0 {
                            TranslateMessage(&msg);
                            DispatchMessageW(&msg);
                        }
                    }

                    let should_exit = ACTIVE_TRACKER.with(|cell| {
                        let mut borrow = cell.borrow_mut();
                        let Some(state) = borrow.as_mut() else {
                            return true;
                        };
                        if state.destroyed {
                            return true;
                        }
                        sync_overlay_now(state);
                        state.destroyed
                    });
                    if should_exit {
                        break;
                    }
                }

                // Phase 4: Clean teardown — unhook WinEvents & destroy overlay window
                unsafe {
                    if !hook_movesize.is_null() {
                        UnhookWinEvent(hook_movesize);
                    }
                    if !hook_object.is_null() {
                        UnhookWinEvent(hook_object);
                    }
                    if !hook_foreground.is_null() {
                        UnhookWinEvent(hook_foreground);
                    }
                }
                ACTIVE_TRACKER.with(|cell| {
                    *cell.borrow_mut() = None;
                });
                let _ = overlay_win.destroy();
            });
    }
}
