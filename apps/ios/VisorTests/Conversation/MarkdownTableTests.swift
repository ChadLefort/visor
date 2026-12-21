import CoreGraphics
import Foundation
import SwiftUI
import Testing
import UIKit

@testable import Visor

@MainActor
struct MarkdownTableTests {
  @Test func wrapsColumnsToFitPhoneWidthAndExpandsRowHeight() {
    let rows = [
      ["Chamber", "Notes"],
      ["04", "The evening chamber schedule ran long across three consecutive lift cycles"],
    ]
    let cells = TableCells.of(rows, style: MarkdownStyle.current(size: .large))
    let wide = cells.widths(nil)
    let narrow = cells.widths(260)

    #expect(narrow.reduce(0, +) <= 260)
    #expect(cells.rowHeights(narrow)[1] > cells.rowHeights(wide)[1])
  }

  @Test func resolvesLinksInsideDrawnTableCells() throws {
    let rows = [
      ["Link"],
      ["See [schedule](https://visor.example/schedule)"],
    ]
    let cells = TableCells.of(rows, style: MarkdownStyle.current(size: .large))
    let width: CGFloat = 280
    let widths = cells.widths(width)
    let heights = cells.rowHeights(widths)
    let point = CGPoint(x: TableCells.pad.width + 50, y: heights[0] + heights[1] / 2)

    #expect(cells.link(at: point, width: width) == URL(string: "https://visor.example/schedule"))
    #expect(cells.link(at: CGPoint(x: 10, y: 10), width: width) == nil)
  }

  @Test func drawsTableIntoGraphicsContextWithoutCrashing() throws {
    let rows = [
      ["Chamber", "Status"],
      ["04", "Overrun"],
      ["11", "On time"],
    ]
    let cells = TableCells.of(rows, style: MarkdownStyle.current(size: .large))
    let widths = cells.widths(320)
    let heights = cells.rowHeights(widths)
    let size = CGSize(width: widths.reduce(0, +), height: heights.reduce(0, +))

    let renderer = UIGraphicsImageRenderer(size: size)
    let image = renderer.image { context in
      cells.draw(in: context.cgContext, bounds: CGRect(origin: .zero, size: size), widths: widths, heights: heights)
    }

    let cgImage = try #require(image.cgImage)

    #expect(cgImage.width > 0)
    #expect(cgImage.height > 0)
  }
}
