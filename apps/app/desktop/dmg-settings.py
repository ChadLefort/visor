# dmgbuild settings for the release DMG (desktop/mac-release.ts runs it with -D app=… -D background=…
# -D window=…). dmgbuild writes Finder's layout itself, so the DMG builds without a GUI session or
# Automation access.
import json
import os.path

app = defines["app"]  # noqa: F821, dmgbuild supplies `defines`
name = os.path.basename(app)

# LZMA, which macOS mounts from 10.15 on; Visor needs macOS 27 anyway.
format = "ULMO"
files = [app]
symlinks = {"Applications": "/Applications"}
icon = os.path.join(app, "Contents/Resources/AppIcon.icns")
background = defines["background"]  # noqa: F821

# DMG_WINDOW from packages/brand/src/templates/dmg-background.ts, which draws the background.
window = json.loads(defines["window"])  # noqa: F821
app_x, applications_x = window["icons"]
background_at, volume_icon_at = window["hidden"]

icon_locations = {
    name: (app_x, window["iconY"]),
    "Applications": (applications_x, window["iconY"]),
    ".background.tiff": tuple(background_at),
    ".VolumeIcon.icns": tuple(volume_icon_at),
}
icon_size = 96
text_size = 13
window_rect = ((200, 160), (window["width"], window["height"]))
default_view = "icon-view"
show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False
show_icon_preview = False
arrange_by = None
