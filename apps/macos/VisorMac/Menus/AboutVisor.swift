import AppKit
import VisorKit

enum AboutVisor {
  static func show(_ release: NewRelease?) {
    NSApp.orderFrontStandardAboutPanel(options: release.map { [.credits: credits($0)] } ?? [:])
  }

  private static func credits(_ release: NewRelease) -> NSAttributedString {
    let centered = NSMutableParagraphStyle()

    centered.alignment = .center

    let look: [NSAttributedString.Key: Any] = [
      .font: NSFont.systemFont(ofSize: NSFont.smallSystemFontSize),
      .foregroundColor: NSColor.labelColor,
      .paragraphStyle: centered,
    ]

    let line = [release.title, release.update].compactMap { $0.map { "\($0). " } }.joined()
    let credits = NSMutableAttributedString(string: line, attributes: look)

    credits.append(
      NSAttributedString(
        string: ReleaseCheckWords.shared.link, attributes: look.merging([.link: release.url]) { $1 }))

    return credits
  }
}
