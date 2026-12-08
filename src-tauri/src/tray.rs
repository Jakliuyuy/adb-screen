use crate::{perform_clean_quit, AppState};
use tauri::{
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager,
};

const TRAY_ID: &str = "adb-screen-tray";
const MENU_OPEN: &str = "tray-open";
const MENU_QUICK_MIRROR: &str = "tray-quick-mirror";
const MENU_STOP_ALL: &str = "tray-stop-all";
const MENU_QUIT: &str = "tray-quit";

pub fn show_and_focus_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let open_item = MenuItem::with_id(
        app,
        MENU_OPEN,
        "打开 ADB Screen / Open ADB Screen",
        true,
        None::<&str>,
    )?;
    let quick_mirror_item = MenuItem::with_id(
        app,
        MENU_QUICK_MIRROR,
        "快速投屏 / Quick Mirror",
        true,
        None::<&str>,
    )?;
    let stop_all_item = MenuItem::with_id(
        app,
        MENU_STOP_ALL,
        "停止所有投屏 / Stop All Sessions",
        true,
        None::<&str>,
    )?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, MENU_QUIT, "退出 / Quit", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &open_item,
            &quick_mirror_item,
            &stop_all_item,
            &sep,
            &quit_item,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("ADB Screen (scrcpy v5.0.1)")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_OPEN => show_and_focus_main_window(app),
            MENU_QUICK_MIRROR => {
                let _ = app.emit("tray-quick-mirror", serde_json::json!({}));
            }
            MENU_STOP_ALL => {
                let state = app.state::<AppState>();
                let _ = state.sessions.stop_all(app);
            }
            MENU_QUIT => {
                perform_clean_quit(app);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_and_focus_main_window(tray.app_handle());
            }
        });

    if let Ok(tray_img) = Image::from_bytes(include_bytes!("../icons/tray.png")) {
        builder = builder.icon(tray_img);
    } else if let Some(default_icon) = app.default_window_icon() {
        builder = builder.icon(default_icon.clone());
    }

    let _tray = builder.build(app)?;
    Ok(())
}
