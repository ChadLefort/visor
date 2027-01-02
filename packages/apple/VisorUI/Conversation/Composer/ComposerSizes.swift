import SwiftUI
import VisorKit

enum ComposerPart {
  case above, edge, text, tools, buttons
}

#if os(macOS)
  import AppKit

  enum ComposerText {
    static let size = DeskText.body.rawValue
    static let font = Font.desk(.body)
    static let mono = Font.mono(.body)
    static var platformFont: PlatformFont { .systemFont(ofSize: size) }
    static let lines = 1...8
  }

  enum ComposerLook {
    static let outer = EdgeInsets()
    static let stack = Space.sm
    static let radius: CGFloat = 26
    static let card = EdgeInsets(top: 18, leading: Space.lg - 6, bottom: 14, trailing: Space.lg - 6)
    static let prompt = Space.sm
    static let questionRowFill = Color.clear
    static let cardStack: CGFloat = 14
    static let fieldTop = Space.xxs
    static let control = CGSize(width: 34, height: 34)
    static let glyph: CGFloat = 16
    static let menuName = Font.mono(.body)
    static let mentionName = Font.desk(.body, weight: .medium)
    static let mentionMark: CGFloat? = 22
    static let menuDetail = Font.desk(.body)
    static let menuInset: CGFloat = 0
    static let commandToken = true
    static let menusInStack = false
    static let newChatPlaceAbove = true
    static let chipChevron = true

    static func chipName(_ model: ModelOption) -> String { model.name }
    static let send = CGSize(width: 30, height: 30)
    static let slimCard = EdgeInsets(top: Space.xs, leading: card.leading, bottom: Space.xs, trailing: Space.xs)
    static let slimField: EdgeInsets = {
      let spare = (control.height - NSLayoutManager().defaultLineHeight(for: ComposerText.platformFont)) / 2

      return EdgeInsets(top: spare, leading: 0, bottom: spare, trailing: 0)
    }()
    // oxlint-disable-next-line visor/comments -- a mention's chip is taller than its line, and NSScrollView would cut it off on the first and last one
    static let chipRoom = EdgeInsets(top: Space.xxs, leading: 0, bottom: Space.xxs, trailing: 0)
    static let restsSlim = true
    static let opening: Animation? = nil
    static let clipsInTray = true
    static var clipChange: Animation { DeskMotion.enter }
  }
#else
  import UIKit

  enum ComposerText {
    static let font = Font.body
    static let mono = Font.mono(15)
    static var platformFont: PlatformFont { .preferredFont(forTextStyle: .body) }
    static let lines = 2...6
  }

  enum ComposerLook {
    static let outer = EdgeInsets(top: 0, leading: 12, bottom: 6, trailing: 12)
    static let stack: CGFloat = 8
    static let card = EdgeInsets(top: 8, leading: 10, bottom: 8, trailing: 10)
    static let prompt: CGFloat = 10
    static var questionRowFill: Color { Palette.panelDark }
    static let cardStack: CGFloat = 6
    static let fieldTop: CGFloat = 12
    static let control = CGSize(width: 42, height: 40)
    static let glyph: CGFloat = 19
    static let overlayBottom: CGFloat = 8
    static let menuName = Font.mono(16)
    static let mentionName = menuName
    static let mentionMark: CGFloat? = nil
    static let menuDetail = ChatFont.subheadline
    static let menuInset: CGFloat = 6
    static let commandToken = false
    static let menusInStack = true
    static let newChatPlaceAbove = false
    static let chipChevron = false

    static func chipName(_ model: ModelOption) -> String { model.shortName }
    static let send = CGSize(width: 22, height: 26)
    static let slimCard = card
    static let restsSlim = false
    static let opening = Animation.snappy
    static let clipsInTray = false
    static let clipChange = Animation.snappy
  }
#endif
