import SwiftUI
import VisorKit

struct CheckGlyph: View {
  let state: GithubCheckState
  var size: CGFloat = 14.5

  var body: some View {
    Group {
      if state == .running {
        LoadingRing(size: size <= 13 ? .mini : .small, tint: Palette.check(state))
      } else {
        Image(systemName: symbol).font(.system(size: size))
      }
    }
    .foregroundStyle(Palette.check(state))
    .frame(width: size + 4)
    .accessibilityElement()
    .accessibilityLabel(state.label)
  }

  private var symbol: String {
    switch state {
    case .failed: "xmark.circle"
    case .passed: "checkmark.circle"
    case .neutral: "minus.circle"
    case .running, .none: "circle.dashed"
    }
  }
}

struct BranchMark: View {
  let pull: GithubPull
  var size: CGFloat = 18

  var body: some View {
    PullGlyph(kind: kind, size: size)
      .foregroundStyle(Palette.stage(pull.conflicts ? "stopped" : pull.stage))
      .frame(width: size + 4)
      .accessibilityElement()
      .accessibilityLabel(pull.conflicts ? "\(pull.statusLabel), conflicts with the base branch" : pull.statusLabel)
  }

  private var kind: PullGlyph.Kind {
    switch pull.state {
    case .merged: .merged
    case .closed: .closed
    default: pull.draft ? .draft : .open
    }
  }
}

// oxlint-disable-next-line visor/comments -- SF Symbols lacks these glyphs
/// SF Symbols has no match for GitHub's pull request marks.
struct PullGlyph: View {
  enum Kind { case open, draft, merged, closed }

  let kind: Kind
  var size: CGFloat = 18

  var body: some View {
    PullPath(kind: kind)
      .stroke(.foreground, style: StrokeStyle(lineWidth: 2 * size / 24, lineCap: .round, lineJoin: .round))
      .frame(width: size, height: size)
      .accessibilityHidden(true)
  }
}

nonisolated private struct PullPath: Shape {
  let kind: PullGlyph.Kind

  func path(in rect: CGRect) -> Path {
    let unit = min(rect.width, rect.height) / 24
    let point = { (x: CGFloat, y: CGFloat) in CGPoint(x: x * unit, y: y * unit) }
    var path = Path()

    func ring(_ x: CGFloat, _ y: CGFloat) {
      path.addEllipse(in: CGRect(x: (x - 3) * unit, y: (y - 3) * unit, width: 6 * unit, height: 6 * unit))
    }

    func line(_ from: (CGFloat, CGFloat), _ to: (CGFloat, CGFloat)) {
      path.move(to: point(from.0, from.1))
      path.addLine(to: point(to.0, to.1))
    }

    ring(6, 6)
    ring(18, 18)

    switch kind {
    case .open:
      line((6, 9), (6, 21))
      path.move(to: point(13, 6))
      path.addLine(to: point(16, 6))
      path.addQuadCurve(to: point(18, 8), control: point(18, 6))
      path.addLine(to: point(18, 15))
    case .draft:
      line((6, 9), (6, 21))
      line((18, 5), (18, 6))
      line((18, 10), (18, 11))
    case .merged:
      path.move(to: point(6, 21))
      path.addLine(to: point(6, 9))
      path.addQuadCurve(to: point(15, 18), control: point(6, 18))
    case .closed:
      line((6, 9), (6, 21))
      line((21, 3), (15, 9))
      line((21, 9), (15, 3))
      line((18, 11.5), (18, 15))
    }

    return path.offsetBy(dx: rect.minX, dy: rect.minY)
  }
}

// oxlint-disable-next-line visor/comments -- SF Symbols lacks this glyph
/// SF Symbols has no match for Git's branch mark.
struct GitBranchGlyph: View {
  var size: CGFloat = 19

  var body: some View {
    BranchPath()
      .stroke(.foreground, style: StrokeStyle(lineWidth: 1.7 * size / 24, lineCap: .round, lineJoin: .round))
      .frame(width: size, height: size)
      .accessibilityHidden(true)
  }
}

extension Image {
  // oxlint-disable-next-line visor/comments -- a Label's icon takes its size and color from an Image
  static var gitBranch: Image {
    let size = CGSize(width: 18, height: 18)

    return Image(size: size, label: Text("Branch")) { context in
      let path = BranchPath().path(in: CGRect(origin: .zero, size: size))

      context.stroke(path, with: .foreground, style: StrokeStyle(lineWidth: 1.7 * size.width / 24, lineCap: .round))
    }
  }
}

nonisolated private struct BranchPath: Shape {
  func path(in rect: CGRect) -> Path {
    let unit = min(rect.width, rect.height) / 24
    var path = Path()

    for center in [CGPoint(x: 6, y: 6), CGPoint(x: 6, y: 18), CGPoint(x: 18, y: 8)] {
      path.addEllipse(in: CGRect(x: (center.x - 2) * unit, y: (center.y - 2) * unit, width: 4 * unit, height: 4 * unit))
    }

    path.move(to: CGPoint(x: 6 * unit, y: 8 * unit))
    path.addLine(to: CGPoint(x: 6 * unit, y: 16 * unit))
    path.move(to: CGPoint(x: 18 * unit, y: 10 * unit))
    path.addCurve(
      to: CGPoint(x: 8 * unit, y: 16 * unit), control1: CGPoint(x: 18 * unit, y: 14 * unit),
      control2: CGPoint(x: 12 * unit, y: 13 * unit))

    return path.offsetBy(dx: rect.minX, dy: rect.minY)
  }
}

struct StageChip: View {
  let label: String
  let stage: String

  var body: some View {
    Text(label).font(.mono(.caption)).lineLimit(1)
      .foregroundStyle(Palette.stage(stage))
      .padding(.horizontal, 9)
      .frame(height: 24)
      .background(Palette.stage(stage).opacity(0.14), in: .capsule)
      .fixedSize()
  }
}

struct LabelChip: View {
  let label: GithubLabel

  var body: some View {
    HStack(spacing: 6) {
      Circle().fill(label.color.flatMap { Color(hexString: $0) } ?? Palette.dim).frame(width: 7, height: 7)
      Text(label.name).lineLimit(1)
    }
    .font(.desk(.caption))
    .foregroundStyle(Palette.muted)
    .padding(.horizontal, 10)
    .frame(height: 24)
    .overlay { Capsule().strokeBorder(Palette.border) }
    .fixedSize()
    .help(label.description ?? "")
  }
}

struct BranchChip: View {
  let name: String
  var size: CGFloat = 12

  var body: some View {
    Text(name).font(.mono(size)).foregroundStyle(Palette.blue).lineLimit(1).truncationMode(.middle)
      .padding(.horizontal, Space.xs)
      .padding(.vertical, 2)
      .background(Palette.blue.opacity(0.14), in: .rect(cornerRadius: 8))
  }
}

struct DiffStat: View {
  let additions: Int
  let deletions: Int

  var body: some View {
    HStack(spacing: 6) {
      Text("+\(additions)").foregroundStyle(Palette.green)
      Text("−\(deletions)").foregroundStyle(Palette.red)

      DiffBlocks(added: additions, removed: deletions)
    }
    .font(.mono(.body))
    .accessibilityElement()
    .accessibilityLabel("\(additions) additions, \(deletions) deletions")
  }
}

struct StackNode<Mark: View>: View {
  let first: Bool
  let last: Bool
  var reach: CGFloat = Space.sm
  var current = false
  @ViewBuilder let mark: Mark

  static var width: CGFloat { 22 }

  var body: some View {
    mark
      .foregroundStyle(current ? Palette.text : Palette.muted)
      .frame(width: 20, height: 20)
      .background(Palette.panel, in: .circle)
      .overlay { Circle().strokeBorder(current ? Palette.accent : Palette.border) }
      .frame(width: Self.width)
      .frame(maxHeight: .infinity)
      .background {
        VStack(spacing: 0) {
          Rectangle().fill(first ? .clear : Palette.border).frame(width: 1)
          Rectangle().fill(last ? .clear : Palette.border).frame(width: 1)
        }
        .padding(.vertical, -reach)
      }
  }
}
