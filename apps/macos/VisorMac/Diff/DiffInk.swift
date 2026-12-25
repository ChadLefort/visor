import AppKit
import SwiftUI
import VisorKit

final class DiffInk {
  private static let lineTint = 0.08
  private static let wordTint = 0.3
  private static let hatchStep: CGFloat = 8
  private static var latest: DiffInk?

  static var current: DiffInk {
    let theme = ThemeStore.shared.theme

    if let latest, latest.theme == theme { return latest }

    let next = DiffInk(theme)

    latest = next

    return next
  }

  let dim = NSColor(Palette.dim).cgColor
  let rule = NSColor(Palette.borderSubtle).cgColor
  let hatch = DiffInk.hatchPattern()
  let selected = NSColor(Palette.accent.opacity(DesktopLayout.shared.selectionShare)).cgColor
  private let theme: VisorTheme
  private var tokens: [String: CGColor] = [:]
  private var words: [String: CGColor] = [:]

  private init(_ theme: VisorTheme) { self.theme = theme }

  func plain(_ kind: PatchFile.Line.Kind) -> CGColor { color(plainHex(kind)) }

  func tint(_ kind: PatchFile.Line.Kind) -> CGColor { color(tintHex(kind)) }

  func lineWash(_ kind: PatchFile.Line.Kind) -> CGColor? {
    kind == .added || kind == .removed ? tint(kind).copy(alpha: Self.lineTint) : nil
  }

  func wordWash(_ kind: PatchFile.Line.Kind) -> CGColor { tint(kind).copy(alpha: Self.wordTint) ?? tint(kind) }

  func color(_ hex: String) -> CGColor {
    if let known = tokens[hex] { return known }

    let alpha = hex.count == 9 ? UInt8(hex.suffix(2), radix: 16) : nil
    let made = Self.color(RGB(hex: String(hex.prefix(7))), alpha: CGFloat(alpha ?? 255) / 255)

    tokens[hex] = made

    return made
  }

  func word(_ hex: String?, _ kind: PatchFile.Line.Kind) -> CGColor {
    let hex = hex ?? plainHex(kind)
    let key = "\(kind == .removed)\(hex)"

    if let known = words[key] { return known }

    let made = readable(hex, kind)

    words[key] = made

    return made
  }

  private func readable(_ hex: String, _ kind: PatchFile.Line.Kind) -> CGColor {
    guard let base = RGB(hex: String(hex.prefix(7))), let panel = theme.hex("panel").flatMap(RGB.init(hex:)),
      let tint = RGB(hex: tintHex(kind))
    else { return color(hex) }

    let wash = panel.mixed(toward: tint, by: Self.lineTint).mixed(toward: tint, by: Self.wordTint)

    return Self.color(theme.readable(base, on: [wash]), alpha: 1)
  }

  private func plainHex(_ kind: PatchFile.Line.Kind) -> String {
    theme.hex(kind == .removed ? "muted" : "text") ?? ""
  }

  private func tintHex(_ kind: PatchFile.Line.Kind) -> String { theme.hex(kind == .removed ? "red" : "green") ?? "" }

  private static func color(_ rgb: RGB?, alpha: CGFloat) -> CGColor {
    guard let rgb else { return NSColor.labelColor.cgColor }

    return CGColor(
      srgbRed: CGFloat(rgb.red) / 255, green: CGFloat(rgb.green) / 255, blue: CGFloat(rgb.blue) / 255, alpha: alpha)
  }

  private static func hatchPattern() -> NSColor {
    let ground = NSColor(Palette.panelDark)
    let stroke = NSColor(Palette.border.opacity(0.6))
    let side = hatchStep

    return NSColor(
      patternImage: NSImage(size: CGSize(width: side, height: side), flipped: false) { tile in
        ground.setFill()
        tile.fill()
        stroke.setStroke()

        for shift in [-side, 0, side] {
          let line = NSBezierPath()

          line.move(to: CGPoint(x: shift - side, y: -side))
          line.line(to: CGPoint(x: shift + 2 * side, y: 2 * side))
          line.lineWidth = 1
          line.stroke()
        }

        return true
      })
  }
}
