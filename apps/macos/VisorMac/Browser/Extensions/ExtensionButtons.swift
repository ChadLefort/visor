import SwiftUI
import VisorKit

struct ExtensionButton: View {
  let item: InstalledExtension
  let session: BrowserSession

  var body: some View {
    Button {
      ExtensionBridge.shared.press(item, in: session)
    } label: {
      Label {
        Text(item.name)
      } icon: {
        ExtensionIcon(image: item.icon, size: 18)
      }
    }
    .background { ExtensionAnchor(button: item.id, session: session) }
    .hint(item.name)
  }
}

struct ExtensionsMenu<Actions: View>: View {
  let session: BrowserSession
  let items: [InstalledExtension]
  @ViewBuilder let actions: Actions

  var body: some View {
    Menu("Extensions", systemImage: "puzzlepiece.extension") {
      ForEach(items) { item in
        Button {
          ExtensionBridge.shared.press(item, in: session)
        } label: {
          Label {
            Text(item.name)
          } icon: {
            ExtensionIcon(image: item.icon, size: 16)
          }
        }
      }
      .labelStyle(.titleAndIcon)

      Divider()
      actions
    }
    .menuStyle(.button)
    .menuIndicator(.hidden)
    .fixedSize()
    .background { ExtensionAnchor(button: ExtensionAnchor.menu, session: session) }
    .hint("Extensions")
  }
}

struct ExtensionIcon: View {
  let image: NSImage?
  let size: CGFloat

  var body: some View {
    if let image {
      MenuMark(image: image, size: size)
    } else {
      Image(systemName: "puzzlepiece.extension")
    }
  }
}

struct ExtensionAnchor: NSViewRepresentable {
  static let menu = "menu"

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
