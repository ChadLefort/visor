import SwiftUI
import VisorKit

struct ExtensionButtons: View {
  static let more = "more"

  let session: BrowserSession
  let items: [InstalledExtension]

  var body: some View {
    ForEach(items) { item in
      Button {
        ExtensionBridge.shared.press(item, in: session)
      } label: {
        Label {
          Text(item.name)
        } icon: {
          ExtensionIcon(item: item, size: 18)
        }
      }
      .buttonStyle(BarButtonStyle())
      .padding(2)
      .background { ExtensionAnchor(button: item.id, session: session) }
      .controlGlass(in: .capsule)
      .hint(item.name)
    }
  }
}

struct ExtensionMenuItems: View {
  let session: BrowserSession
  let items: [InstalledExtension]

  var body: some View {
    ForEach(items) { item in
      Button {
        ExtensionBridge.shared.press(item, in: session)
      } label: {
        Label {
          Text(item.name)
        } icon: {
          ExtensionIcon(item: item, size: 16)
        }
      }
    }
  }
}

struct ExtensionIcon: View {
  let item: InstalledExtension
  let size: CGFloat

  var body: some View {
    if let icon = item.icon {
      Image(nsImage: sized(icon))
    } else {
      Image(systemName: "puzzlepiece.extension")
    }
  }

  // oxlint-disable-next-line visor/comments -- an AppKit menu draws an image at the image's own size
  private func sized(_ icon: NSImage) -> NSImage {
    let copy = icon.copy() as? NSImage ?? icon

    copy.size = NSSize(width: size, height: size)

    return copy
  }
}

struct ExtensionAnchor: NSViewRepresentable {
  let button: String
  let session: BrowserSession

  func makeNSView(context: Context) -> ExtensionAnchorView {
    let view = ExtensionAnchorView()

    ExtensionBridge.shared.add(view)

    return view
  }

  func updateNSView(_ view: ExtensionAnchorView, context: Context) {
    view.button = button
    view.session = session
  }
}

final class ExtensionAnchorView: NSView {
  var button = ""
  weak var session: BrowserSession?
}
