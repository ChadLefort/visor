import SwiftUI
import VisorKit

final class BrowserToolsModel {
  let session: BrowserSession
  let browser: PaneID

  init(session: BrowserSession, browser: PaneID) {
    self.session = session
    self.browser = browser
  }

  var subtitle: String? { session.shown?.address?.host(percentEncoded: false) }

  func end() { session.stopInspecting() }
}

struct BrowserToolsPane: View {
  let model: BrowserToolsModel

  private struct Shown: Equatable {
    let tab: BrowserTab.ID?
    let ready: Bool
  }

  var body: some View {
    let tab = model.session.shown

    ZStack {
      if let tab, let tools = tab.tools {
        BrowserTabView(hosts: tools.hosts).id(tab.id).opacity(tools.ready ? 1 : 0)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(Palette.bg)
    .onChange(of: Shown(tab: tab?.id, ready: tab?.browserReady ?? false), initial: true) { tab?.inspect() }
    .onChange(of: ThemeStore.shared.theme) { model.session.dressTools() }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Developer tools")
  }
}

extension DevToolsLook {
  private static let font =
    Fonts.monoFile.flatMap { try? Data(contentsOf: $0) } ?? Data()

  static var current: DevToolsLook { DevToolsLook(theme: ThemeStore.shared.theme, font: font) }
}
