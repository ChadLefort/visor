# dmgbuild settings for the release DMG (desktop/release.ts runs it with -D app=… -D background=…).
# dmgbuild writes Finder's layout itself, so the DMG builds without a GUI session or Automation access.
import os.path

app = defines["app"]  # noqa: F821, dmgbuild supplies `defines`
name = os.path.basename(app)

# LZMA, which macOS mounts from 10.15 on; Visor needs Sequoia anyway.
format = "ULMO"
files = [app]
symlinks = {"Applications": "/Applications"}
icon = os.path.join(app, "Contents/Resources/AppIcon.icns")
background = defines["background"]  # noqa: F821

# dmg-background.png draws its tiles under these centres. The background and volume icon dmgbuild adds go in
# the background's far corner, out of sight when Finder shows hidden files, even in a window a
# tiling window manager stretches.
icon_locations = {
    name: (170, 200),
    "Applications": (470, 200),
    ".background.tiff": (2240, 1480),
    ".VolumeIcon.icns": (2400, 1480),
}
icon_size = 96
text_size = 13
window_rect = ((200, 160), (640, 400))
default_view = "icon-view"
show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False
show_icon_preview = False
arrange_by = None
