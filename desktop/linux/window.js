import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import WebKit from 'gi://WebKit?version=6.0';

const APP_ID = 'top.gzykzy.QingJu';
const TITLE = '青橘放映室';
const ORIGIN = 'http://127.0.0.1:38157';
const lib = Gio.File.new_for_uri(import.meta.url).get_parent();
const stateFile = GLib.build_filenamev([GLib.get_user_config_dir(), 'qingju', 'window.json']);
const app = new Gtk.Application({application_id: APP_ID});
GLib.set_application_name(TITLE);
GLib.set_prgname(APP_ID);
Gtk.Window.set_default_icon_name(APP_ID);

function windowState() {
    try {
        const [, data] = GLib.file_get_contents(stateFile);
        return JSON.parse(new TextDecoder().decode(data)) || {};
    } catch { return {}; }
}

function saveState(window) {
    if (window.is_fullscreen()) return;
    const [width, height] = window.get_default_size();
    try {
        GLib.mkdir_with_parents(GLib.path_get_dirname(stateFile), 0o700);
        GLib.file_set_contents(stateFile, JSON.stringify({width, height, maximized: window.is_maximized()}));
    } catch (error) { console.warn(error.message); }
}

function styleTitleBar(window, header) {
    header.add_css_class('qingju-title');
    const provider = new Gtk.CssProvider();
    Gtk.StyleContext.add_provider_for_display(window.get_display(), provider,
        Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
    let last = '';
    const apply = (rgb) => {
        if (!/^rgb\(\d{1,3}, \d{1,3}, \d{1,3}\)$/.test(rgb) || rgb === last) return;
        last = rgb;
        const [r, g, b] = rgb.match(/\d+/g).map(Number);
        const dark = 0.2126 * r + 0.7152 * g + 0.0722 * b < 140;
        const ink = dark ? '#e6eefb' : '#536581';
        // Keep the lower edge entirely solid, including when the window loses focus.
        provider.load_from_string(`
            /* On non-composited desktops solid-csd adds 4px padding and a 1px border. */
            window.qingju-fullscreen, window.qingju-fullscreen:backdrop {
                padding: 0;
                margin: 0;
                border: none;
                border-radius: 0;
                box-shadow: none;
            }
            headerbar.qingju-title, headerbar.qingju-title:backdrop {
                min-height: 42px;
                padding: 0 6px;
                color: ${ink};
                background-color: ${rgb};
                background-image: linear-gradient(to bottom, alpha(${rgb}, 0) 0%, ${rgb} 94%),
                    linear-gradient(to right, alpha(#6588f0, 0.16), alpha(#96adff, 0.025) 45%, alpha(#b38deb, 0.16));
                box-shadow: none;
                border: none;
                text-shadow: none;
            }
            headerbar.qingju-title button, headerbar.qingju-title button:backdrop {
                color: ${ink};
                background: transparent;
                box-shadow: none;
                border-color: transparent;
                -gtk-icon-shadow: none;
                min-height: 26px;
                margin-top: 0;
                margin-bottom: 0;
            }
            headerbar.qingju-title button:disabled { opacity: 0.38; }
            headerbar.qingju-title button:hover { background-color: alpha(${ink}, 0.10); }
            headerbar.qingju-title button:active { background-color: alpha(${ink}, 0.18); }
            headerbar.qingju-title button.close:hover { color: white; background-color: #c42b1c; }
            headerbar.qingju-title label { font-size: 13px; font-weight: 600; }
        `);
    };
    apply('rgb(255, 255, 255)');
    return apply;
}

function start(window) {
    const header = new Gtk.HeaderBar();
    const applyTitleColor = styleTitleBar(window, header);
    // Leave the rest of GtkHeaderBar to GTK for native dragging and window controls.
    header.set_title_widget(new Gtk.Box());
    const brand = new Gtk.Box({spacing: 8, margin_start: 10, can_target: false});
    brand.append(new Gtk.Image({icon_name: APP_ID, pixel_size: 17}));
    brand.append(new Gtk.Label({label: TITLE}));
    header.pack_start(brand);
    window.set_titlebar(header);
    const quit = new Gio.SimpleAction({name: 'quit'});
    quit.connect('activate', () => window.close());
    window.add_action(quit);
    app.set_accels_for_action('win.quit', ['<Control>q']);
    const stack = new Gtk.Stack();
    const busy = new Gtk.Spinner({spinning: true, width_request: 28, height_request: 28, halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER});
    stack.add_child(busy);
    window.set_child(stack);
    window.present();
    let proc, view, quitting = false;
    const fail = (text) => {
        if (quitting) return;
        const error = new Gtk.Label({label: text, wrap: true, selectable: true, justify: Gtk.Justification.CENTER});
        stack.add_child(error);
        stack.set_visible_child(error);
        busy.stop();
    };
    window.connect('close-request', () => {
        quitting = true;
        saveState(window);
        // Closing the pipe also stops the sidecar if the GUI crashes.
        proc?.get_stdin_pipe().close(null);
        return false;
    });
    function load(updateBridge) {
        const session = WebKit.NetworkSession.new(
            GLib.build_filenamev([GLib.get_user_data_dir(), 'qingju', 'webkit']),
            GLib.build_filenamev([GLib.get_user_cache_dir(), 'qingju', 'webkit']));
        // Playback begins asynchronously after the user selects an episode.
        const policies = new WebKit.WebsitePolicies({autoplay: WebKit.AutoplayPolicy.ALLOW});
        view = new WebKit.WebView({network_session: session, website_policies: policies});
        const content = view.get_user_content_manager();
        content.add_script(new WebKit.UserScript(updateBridge, WebKit.UserContentInjectedFrames.TOP_FRAME,
            WebKit.UserScriptInjectionTime.START, null, null));
        content.register_script_message_handler('titleColor', null);
        content.connect('script-message-received::titleColor', (_, value) => {
            if (view.get_uri()?.startsWith(`${ORIGIN}/`)) applyTitleColor(value.to_string());
        });
        content.add_script(new WebKit.UserScript(`
            (() => {
                if (location.origin !== '${ORIGIN}') return;
                const root = document.documentElement;
                root.dataset.desktopShell = 'linux';
                const updateTitleColor = () => {
                    const el = document.querySelector('.xnm-topbar') || document.querySelector('.xnm-side');
                    if (el) window.webkit.messageHandlers.titleColor.postMessage(getComputedStyle(el).backgroundColor);
                };
                requestAnimationFrame(updateTitleColor);
                window.addEventListener('load', updateTitleColor);
                matchMedia('(prefers-color-scheme: dark)').addEventListener('change', updateTitleColor);
                new MutationObserver(updateTitleColor).observe(root,
                    {attributes: true, attributeFilter: ['data-theme', 'class', 'style']});
            })();
        `, WebKit.UserContentInjectedFrames.TOP_FRAME, WebKit.UserScriptInjectionTime.END, null, null));
        const settings = view.get_settings();
        settings.set_enable_mediasource(true);
        settings.set_enable_fullscreen(true);
        settings.set_media_playback_requires_user_gesture(false);
        settings.set_enable_write_console_messages_to_stdout(false);
        for (const [name, key, action] of [
            ['back', '<Alt>Left', () => { if (view.can_go_back()) view.go_back(); }],
            ['forward', '<Alt>Right', () => { if (view.can_go_forward()) view.go_forward(); }],
        ]) {
            const shortcut = new Gio.SimpleAction({name});
            shortcut.connect('activate', action);
            window.add_action(shortcut);
            app.set_accels_for_action(`win.${name}`, [key]);
        }
        view.connect('decide-policy', (_, decision, type) => {
            if (type !== WebKit.PolicyDecisionType.NAVIGATION_ACTION && type !== WebKit.PolicyDecisionType.NEW_WINDOW_ACTION) return false;
            const action = decision.get_navigation_action();
            const uri = action.get_request().get_uri();
            if (type === WebKit.PolicyDecisionType.NAVIGATION_ACTION && uri.startsWith(`${ORIGIN}/`)) return false;
            decision.ignore();
            if (action.is_user_gesture() && /^https?:\/\//i.test(uri)) {
                try { Gio.AppInfo.launch_default_for_uri(uri, null); }
                catch (error) { console.warn(error.message); }
            }
            return true;
        });
        // GTK's client-side resize border can remain when only the header is hidden.
        view.connect('enter-fullscreen', () => {
            header.visible = false;
            window.add_css_class('qingju-fullscreen');
            window.fullscreen();
            return false;
        });
        view.connect('leave-fullscreen', () => {
            window.unfullscreen();
            window.remove_css_class('qingju-fullscreen');
            header.visible = true;
            return false;
        });
        view.connect('web-process-terminated', () => fail('页面进程意外退出，请重新启动青橘放映室。'));
        view.connect('load-failed', (_, event, uri) => {
            if (uri === `${ORIGIN}/`) fail('本地页面加载失败，请检查安装文件或重新安装。');
            return true;
        });
        stack.add_child(view);
        stack.set_visible_child(view);
        busy.stop();
        const request = WebKit.URIRequest.new(`${ORIGIN}/`);
        request.get_http_headers().replace('Cache-Control', 'no-cache');
        view.load_request(request);
    }
    try {
        proc = Gio.Subprocess.new([lib.get_child('qingju-server').get_path()],
            Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE);
        const reader = new Gio.DataInputStream({base_stream: proc.get_stdout_pipe()});
        reader.read_line_async(GLib.PRIORITY_DEFAULT, null, (stream, result) => {
            if (quitting) return;
            try {
                const [line] = stream.read_line_finish_utf8(result);
                if (line === 'PORT_BUSY') return fail('本地端口 38157 已占用。请关闭占用该端口的程序后重试。');
                if (line !== ORIGIN) return fail('本地服务启动失败，请检查安装文件。');
                proc.wait_async(null, () => fail('本地服务已停止，请重新启动青橘放映室。'));
                const [bootstrap] = stream.read_line_utf8(null);
                if (!bootstrap) return fail('桌面更新模块初始化失败。');
                load(new TextDecoder().decode(GLib.base64_decode(bootstrap)));
                stream.read_line_async(GLib.PRIORITY_DEFAULT, null, (pipe, result) => {
                    if (quitting) return;
                    const [command] = pipe.read_line_finish_utf8(result);
                    if (command === 'QUIT_FOR_UPDATE') window.close();
                });
            } catch (error) { console.error(error.message); fail('窗口初始化失败，请检查 WebKitGTK 和用户目录。'); }
        });
    } catch (error) { console.error(error.message); fail('未找到本地服务，请重新安装青橘放映室。'); }
}

app.connect('activate', () => {
    if (app.active_window) { app.active_window.present(); return; }
    const state = windowState();
    const window = new Gtk.ApplicationWindow({application: app, title: TITLE, icon_name: APP_ID});
    const screen = window.get_display().get_monitors().get_item(0)?.get_geometry();
    window.set_default_size(Math.min(Number(state.width) || 1280, (screen?.width || 1440) - 48),
        Math.min(Number(state.height) || 820, (screen?.height || 900) - 96));
    if (state.maximized) window.maximize();
    start(window);
});
app.run([]);
