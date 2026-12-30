import SwiftUI
import VisorKit

struct StageCanvas: View {
  let stages: [WorkflowStage]
  let picked: String?
  let pick: (String) -> Void
  let change: ([WorkflowStage]) -> Void

  @State private var width: CGFloat = 0
  @State private var moving: (id: String, by: CGSize)?
  @State private var drawing: Drawing?
  @FocusState private var focused: Bool

  var body: some View {
    let board = StageBoard(stages: stages, width: width)

    VStack(alignment: .leading, spacing: 0) {
      bar

      ScrollView(.horizontal) {
        ZStack(alignment: .topLeading) {
          lines(board)

          ForEach(Array(stages.enumerated()), id: \.element.id) { index, stage in
            node(stage, index: index, board: board)
          }

          addNode(board)

          if let drawing { drawn(drawing, board: board) }
        }
        .frame(width: max(board.size.width, width), height: board.size.height, alignment: .topLeading)
        .coordinateSpace(.named(Self.space))
      }
      .scrollIndicators(.automatic)
      .onGeometryChange(for: CGFloat.self, of: \.size.width) { width = $0 }

      legend
    }
    .deskPanel()
    .focusable()
    .focusEffectDisabled()
    .focused($focused)
    .onKeyPress(.leftArrow) { step(-1) }
    .onKeyPress(.rightArrow) { step(1) }
    .onDeleteCommand {
      if let picked { remove(picked) }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Stages")
  }

  private static let space = "stages"

  // MARK: Lines

  private func lines(_ board: StageBoard) -> some View {
    let rail = Palette.dim

    return Canvas { context, _ in
      for link in board.links {
        guard let from = center(link.from, board), let to = center(link.to, board) else { continue }

        let (path, head) = StageLine.next(from: from, to: to, forked: board.forked)

        context.stroke(path, with: .color(rail), style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
        context.fill(head, with: .color(rail))
      }

      for skip in board.skips {
        guard let from = center(skip.from, board), let to = center(skip.to, board) else { continue }

        let (path, head) = StageLine.arc(from: from, to: to, lift: 44)

        context.stroke(path, with: .color(rail), style: StrokeStyle(lineWidth: 2, lineCap: .round, dash: [5, 6]))
        context.fill(head, with: .color(rail))
      }

      if let picked, let at = stages.index(of: picked), let from = center(picked, board) {
        for target in stages[at].returnsTo {
          guard let to = center(target, board), let back = stages.index(of: target) else { continue }

          let lift = min(118, 40 + 20 * CGFloat(abs(at - back)))
          let (path, head) = StageLine.arc(from: from, to: to, lift: lift)

          context.stroke(path, with: .color(Palette.accent), style: StrokeStyle(lineWidth: 2, lineCap: .round))
          context.fill(head, with: .color(Palette.accent))
        }
      }
    }
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }

  private func drawn(_ drawing: Drawing, board: StageBoard) -> some View {
    let from = center(drawing.from, board).map {
      drawing.back ? CGPoint(x: $0.x, y: $0.y - StageBoard.radius) : CGPoint(x: $0.x + StageBoard.radius, y: $0.y)
    }

    return Path { path in
      guard let from else { return }

      path.move(to: from)
      path.addLine(to: drawing.to)
    }
    .stroke(
      landing(drawing, board: board) == nil ? Palette.red : Palette.accent,
      style: StrokeStyle(lineWidth: 2, lineCap: .round, dash: [4, 4])
    )
    .allowsHitTesting(false)
  }

  private func center(_ id: String, _ board: StageBoard) -> CGPoint? {
    guard var point = board.centers[id] else { return nil }

    if let moving, moving.id == id {
      point.x += moving.by.width
      point.y += moving.by.height
    }

    return point
  }

  // MARK: Stages

  private func node(_ stage: WorkflowStage, index: Int, board: StageBoard) -> some View {
    let chosen = stage.id == picked
    let center = center(stage.id, board) ?? .zero
    let tint = chosen ? Palette.accent : stage.enabled ? Palette.text : Palette.muted

    return VStack(spacing: Space.xs) {
      if let lane = board.laneNames[stage.id] {
        Text(lane).font(.desk(.tag, weight: .semibold)).foregroundStyle(Palette.muted)
          .fixedSize()
          .frame(height: 0, alignment: .bottom)
          .offset(y: -Space.md)
      }

      ZStack {
        Circle()
          .fill(Palette.bg)
        Circle()
          .strokeBorder(
            chosen ? Palette.accent : Palette.dim,
            style: StrokeStyle(lineWidth: 2, dash: stage.enabled ? [] : [5, 4]))

        Text("\(board.steps[index])").font(.mono(18)).foregroundStyle(tint)
      }
      .frame(width: StageBoard.radius * 2, height: StageBoard.radius * 2)
      .overlay { if chosen { handles(stage, index: index) } }

      Text(stage.label)
        .font(.mono(.caption))
        .foregroundStyle(tint)
        .multilineTextAlignment(.center)
        .lineLimit(3)

      VStack(spacing: Space.xxs) {
        ForEach(stage.tags + (board.worktree.contains(stage.id) ? ["Worktree"] : []), id: \.self) { tag in
          Text(tag)
            .font(.mono(10.5))
            .foregroundStyle(tag == "Worktree" ? Palette.accent : Palette.muted)
            .padding(.horizontal, 6)
            .padding(.vertical, 1)
            .overlay { RoundedRectangle(cornerRadius: 4).strokeBorder(Palette.border) }
            .fixedSize()
        }
      }
    }
    .frame(width: StageBoard.nodeWidth)
    .contentShape(.rect)
    .gesture(move(stage, board: board))
    .onTapGesture {
      pick(stage.id)
      focused = true
    }
    .contextMenu { menu(stage) }
    .help(stage.label)
    .accessibilityElement(children: .combine)
    .accessibilityLabel((["\(board.steps[index]). \(stage.label)"] + stage.tags).joined(separator: ", "))
    .accessibilityAddTraits(chosen ? [.isButton, .isSelected] : .isButton)
    .accessibilityAction { pick(stage.id) }
    .frame(width: StageBoard.nodeWidth, height: board.nodeHeight, alignment: .top)
    .position(x: center.x, y: center.y - StageBoard.radius + board.nodeHeight / 2)
  }

  @ViewBuilder
  private func menu(_ stage: WorkflowStage) -> some View {
    Button("Move earlier", systemImage: "arrow.left") { change(stages.moving(stage.id, by: -1)) }
      .disabled(!stages.canMove(stage.id, by: -1))
    Button("Move later", systemImage: "arrow.right") { change(stages.moving(stage.id, by: 1)) }
      .disabled(!stages.canMove(stage.id, by: 1))

    Divider()

    Button(stage.enabled ? "Turn off" : "Turn on", systemImage: stage.enabled ? "pause.circle" : "play.circle") {
      change(stages.changing(stage.id) { $0.enabled.toggle() })
    }

    if stage.position != nil {
      Button("Put back in line", systemImage: "arrow.uturn.backward") {
        change(stages.changing(stage.id) { $0.position = nil })
      }
    }

    Button("Duplicate", systemImage: "plus.square.on.square") {
      let copied = stages.duplicating(stage.id)

      change(copied.stages)
      pick(copied.id)
    }
    .disabled(stage.inSplitLane)

    Divider()

    Button("Remove", systemImage: "trash", role: .destructive) { remove(stage.id) }
      .disabled(stages.count == 1 || stage.inSplitLane)
  }

  private func handles(_ stage: WorkflowStage, index: Int) -> some View {
    let canGoBack = !stages.returnChoices(index).isEmpty

    return ZStack {
      handle(stage, back: false)
        .offset(x: StageBoard.radius)
        .help("Drag to the stage that comes next")

      if canGoBack {
        handle(stage, back: true)
          .offset(y: -StageBoard.radius)
          .help("Drag to an earlier stage this one can go back to")
      }
    }
  }

  private func handle(_ stage: WorkflowStage, back: Bool) -> some View {
    ZStack {
      Circle().fill(back ? Palette.accent : Palette.bg)
      Circle().strokeBorder(Palette.accent, lineWidth: 2)
    }
    .frame(width: 12, height: 12)
    .padding(6)
    .contentShape(.circle)
    .pointerStyle(.grabIdle)
    .gesture(
      DragGesture(minimumDistance: 2, coordinateSpace: .named(Self.space))
        .onChanged { drawing = Drawing(from: stage.id, back: back, to: $0.location) }
        .onEnded { _ in
          if let drawing, let target = landing(drawing, board: StageBoard(stages: stages, width: width)) {
            change(
              drawing.back
                ? stages.settingReturn(drawing.from, to: target, true) : stages.placing(target, after: drawing.from))
          }

          drawing = nil
        })
  }

  private func landing(_ drawing: Drawing, board: StageBoard) -> String? {
    guard let target = board.stage(at: drawing.to), target != drawing.from, let from = stages.index(of: drawing.from)
    else { return nil }

    if drawing.back {
      return stages.returnChoices(from).contains { $0.id == target } && !stages[from].returnsTo.contains(target)
        ? target : nil
    }

    return stages.canPlace(target, after: drawing.from) && stages[safe: from + 1]?.id != target ? target : nil
  }

  private func move(_ stage: WorkflowStage, board: StageBoard) -> some Gesture {
    DragGesture(minimumDistance: 4, coordinateSpace: .named(Self.space))
      .onChanged { moving = (stage.id, $0.translation) }
      .onEnded { value in
        moving = nil

        guard let place = board.place(of: stage.id, movedBy: value.translation) else { return }

        change(stages.changing(stage.id) { $0.position = place })
        pick(stage.id)
      }
  }

  private func addNode(_ board: StageBoard) -> some View {
    Button {
      let added = stages.adding()

      change(added.stages)
      pick(added.id)
    } label: {
      VStack(spacing: Space.xs) {
        Image(systemName: "plus")
          .font(.system(size: 18, weight: .medium))
          .foregroundStyle(Palette.muted)
          .frame(width: StageBoard.radius * 2, height: StageBoard.radius * 2)
          .overlay { Circle().strokeBorder(Palette.dim, style: StrokeStyle(lineWidth: 2, dash: [5, 4])) }
          .contentShape(.circle)

        Text("Add stage").font(.mono(.caption)).foregroundStyle(Palette.muted)
      }
      .frame(width: StageBoard.nodeWidth)
    }
    .buttonStyle(.plain)
    .disabled(stages.count >= WorkflowDraft.stageLimit)
    .help("Add a stage at the end")
    .frame(width: StageBoard.nodeWidth, height: board.nodeHeight, alignment: .top)
    .position(x: board.addCenter.x, y: board.addCenter.y - StageBoard.radius + board.nodeHeight / 2)
  }

  private var bar: some View {
    HStack(spacing: Space.md) {
      Text(
        "Drag a stage's right handle to the next stage, or its top handle to an earlier one it can go back to."
      )
      .font(.desk(.caption))
      .foregroundStyle(Palette.muted)
      .fixedSize(horizontal: false, vertical: true)

      Spacer(minLength: 0)

      Button("Tidy up", systemImage: "sparkles") {
        change(
          stages.map { stage in
            var stage = stage

            stage.position = nil

            return stage
          })
      }
      .buttonStyle(QuietButtonStyle())
      .font(.desk(.body, weight: .medium))
      .disabled(stages.allSatisfy { $0.position == nil })
      .help("Put every stage back in line")
    }
    .padding(.leading, Space.xl)
    .padding(.trailing, Space.md)
    .padding(.vertical, Space.sm)
    .overlay(alignment: .bottom) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
  }

  private var legend: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Space.xl) {
        keys
        Spacer(minLength: 0)
        Text("← → pick a stage · Delete removes it").foregroundStyle(Palette.dim)
      }

      HStack(spacing: Space.md) { keys }.frame(maxWidth: .infinity, alignment: .leading)
    }
    .lineLimit(1)
    .font(.desk(.caption))
    .foregroundStyle(Palette.muted)
    .padding(.horizontal, Space.lg)
    .padding(.vertical, Space.sm)
    .overlay(alignment: .top) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
  }

  @ViewBuilder private var keys: some View {
    key("Comes next", dash: [], tint: Palette.dim)
    key("Can be left out", dash: [5, 6], tint: Palette.dim)
    key("Picked stage can go back", dash: [], tint: Palette.accent)
  }

  private func key(_ title: String, dash: [CGFloat], tint: Color) -> some View {
    HStack(spacing: Space.xs) {
      Path { path in
        path.move(to: CGPoint(x: 0, y: 5))
        path.addLine(to: CGPoint(x: 24, y: 5))
      }
      .stroke(tint, style: StrokeStyle(lineWidth: 2, lineCap: .round, dash: dash))
      .frame(width: 24, height: 10)

      Text(title)
    }
  }

  private func step(_ by: Int) -> KeyPress.Result {
    let at = picked.flatMap { stages.index(of: $0) } ?? 0

    guard let next = stages[safe: at + by] else { return .ignored }

    pick(next.id)

    return .handled
  }

  private func remove(_ id: String) {
    guard stages.count > 1, let at = stages.index(of: id), !stages[at].inSplitLane else { return }

    let rest = stages.removing(id)

    change(rest)

    if let next = rest[safe: min(at, rest.count - 1)] { pick(next.id) }
  }
}

private struct Drawing {
  let from: String
  let back: Bool
  let to: CGPoint
}

struct StageCanvasGhost: View {
  var body: some View {
    HStack(alignment: .top, spacing: 0) {
      ForEach(0..<5, id: \.self) { stage in
        VStack(spacing: Space.xs) {
          Circle().fill(Palette.border).frame(width: StageBoard.radius * 2, height: StageBoard.radius * 2)
          Text(GhostSamples.line(stage + 2).prefix(9)).font(.desk(.body, weight: .medium)).lineLimit(1)
        }
        .frame(width: StageBoard.nodeWidth)
        .ghost(stage, label: stage == 0 ? "Loading the workflow" : nil)
        .frame(width: StageBoard.nodeWidth * 1.2)
      }
    }
    .padding(.vertical, Space.xl)
  }
}

extension Array {
  fileprivate subscript(safe index: Int) -> Element? { indices.contains(index) ? self[index] : nil }
}

private struct StageBoard {
  static let nodeWidth: CGFloat = 120
  static let radius: CGFloat = 28
  private static let slot = CGFloat(StageCanvasUnits.shared.slot)
  private static let laneDrop = CGFloat(StageCanvasUnits.shared.laneDrop)
  private static let gutter = CGFloat(StageCanvasUnits.shared.laneGutter)
  private static let widest = CGSize(width: 1.2, height: 0.8)
  private static let narrowest: CGFloat = 0.9
  private static let margin = CGSize(width: 28, height: 100)

  let centers: [String: CGPoint]
  let addCenter: CGPoint
  let size: CGSize
  let steps: [Int]
  let links: [(from: String, to: String)]
  let skips: [(from: String, to: String)]
  let laneNames: [String: String]
  let forked: Bool
  let worktree: Set<String>
  let nodeHeight: CGFloat = 200
  private let origin: CGPoint
  private let stretch: CGSize

  init(stages: [WorkflowStage], width: CGFloat) {
    let lanes = stages.lanes
    let steps = stages.steps
    let split = stages.indices.filter { lanes[$0] == "split" }
    let forked = !split.isEmpty
    let auto = forked ? Self.forkPlaces(stages, lanes: lanes, steps: steps) : Self.railPlaces(stages)
    let places = Self.settled(auto, stages: stages)

    let xs = places.values.map(\.x)
    let ys = places.values.map(\.y)
    let low = CGPoint(x: xs.min() ?? 0, y: ys.min() ?? 0)
    let span = (xs.max() ?? 0) - low.x
    let fit = span > 0 ? (width - 2 * Self.margin.width - Self.nodeWidth) / span : Self.widest.width
    let stretch = CGSize(width: min(Self.widest.width, max(Self.narrowest, fit)), height: Self.widest.height)
    let origin = CGPoint(
      x: Self.margin.width - low.x * stretch.width, y: Self.margin.height - low.y * stretch.height)

    func center(_ place: CGPoint) -> CGPoint {
      CGPoint(
        x: origin.x + place.x * stretch.width + Self.nodeWidth / 2,
        y: origin.y + place.y * stretch.height + Self.radius)
    }

    self.origin = origin
    self.stretch = stretch
    self.steps = steps
    self.forked = forked
    centers = places.filter { $0.key != Self.add }.mapValues(center)
    addCenter = center(places[Self.add] ?? .zero)
    size = CGSize(
      width: (xs.max() ?? 0) * stretch.width + origin.x + Self.nodeWidth + Self.margin.width,
      height: (ys.max() ?? 0) * stretch.height + origin.y + nodeHeight + Space.lg)
    links = Self.links(stages, lanes: lanes).map { (stages[$0.0].id, stages[$0.1].id) }
    skips = Self.skips(stages, links: links)
    laneNames = Self.laneNames(stages, lanes: lanes)
    worktree = Self.worktree(stages, lanes: lanes)
  }

  func stage(at point: CGPoint) -> String? {
    centers.first { _, center in
      abs(point.x - center.x) < Self.nodeWidth / 2 && point.y > center.y - Self.radius - 8 && point.y < center.y + 80
    }?.key
  }

  func place(of id: String, movedBy translation: CGSize) -> WorkflowStage.Place? {
    guard let center = centers[id] else { return nil }

    let x = (center.x + translation.width - Self.nodeWidth / 2 - origin.x) / stretch.width
    let y = (center.y + translation.height - Self.radius - origin.y) / stretch.height
    let bound = CGFloat(WorkflowDraft.canvasLimit)

    return WorkflowStage.Place(
      x: Int(min(bound, max(-bound, x)).rounded()), y: Int(min(bound, max(-bound, y)).rounded()))
  }

  private static let add = ":add"

  private static func settled(_ auto: [String: CGPoint], stages: [WorkflowStage]) -> [String: CGPoint] {
    var places: [String: CGPoint] = [:]

    for stage in stages { places[stage.id] = stage.position.map { CGPoint(x: $0.x, y: $0.y) } }

    for id in stages.map(\.id) + [add] where places[id] == nil {
      guard var place = auto[id] else { continue }

      while places.values.contains(where: { abs($0.x - place.x) < slot / 2 && abs($0.y - place.y) < laneDrop }) {
        place.y += laneDrop
      }

      places[id] = place
    }

    return places
  }

  private static func railPlaces(_ stages: [WorkflowStage]) -> [String: CGPoint] {
    let ids = stages.map(\.id) + [add]

    return Dictionary(uniqueKeysWithValues: ids.enumerated().map { ($1, CGPoint(x: CGFloat($0) * slot, y: 0)) })
  }

  private static func forkPlaces(_ stages: [WorkflowStage], lanes: [String?], steps: [Int]) -> [String: CGPoint] {
    let first = stages.firstIndex(where: \.enabled) ?? 0
    let here = lanes.filter { $0 == "here" }.count
    let split = lanes.filter { $0 == "split" }.count
    let gutters: Set<Int> = [first + 1, first + 1 + max(here, split)]
    let addColumn = steps.max() ?? 0
    let columns = (0...addColumn).reduce(into: [CGFloat]()) { xs, column in
      xs.append(xs.last.map { $0 + slot + (gutters.contains(column) ? gutter : 0) } ?? 0)
    }

    var places = [add: CGPoint(x: columns[addColumn], y: 0)]

    for (index, stage) in stages.enumerated() {
      places[stage.id] = CGPoint(x: columns[steps[index] - 1], y: lanes[index] == "split" ? laneDrop : 0)
    }

    return places
  }

  private static func links(_ stages: [WorkflowStage], lanes: [String?]) -> [(Int, Int)] {
    func pairs(_ indexes: [Int?]) -> [(Int, Int)] {
      zip(indexes, indexes.dropFirst()).compactMap { from, to in from.flatMap { from in to.map { (from, $0) } } }
    }

    let split = stages.indices.filter { lanes[$0] == "split" }

    guard let last = split.last else { return pairs(stages.indices.map(Optional.some)) }

    let first = stages.firstIndex(where: \.enabled) ?? 0
    let here = stages.indices.filter { lanes[$0] == "here" }
    let rejoin = last + 1 < stages.count ? last + 1 : nil

    return pairs((0...first).map(Optional.some)) + pairs([first] + here.map(Optional.some) + [rejoin])
      + pairs([first] + split.map(Optional.some) + [rejoin]) + pairs((last + 1..<stages.count).map(Optional.some))
  }

  private static func skips(
    _ stages: [WorkflowStage], links: [(from: String, to: String)]
  ) -> [(from: String, to: String)] {
    stages.compactMap { stage in
      guard stage.skippable, stage.enabled, let before = links.first(where: { $0.to == stage.id })?.from,
        let after = links.first(where: { $0.from == stage.id })?.to
      else { return nil }

      return (before, after)
    }
  }

  private static func laneNames(_ stages: [WorkflowStage], lanes: [String?]) -> [String: String] {
    var names: [String: String] = [:]

    for index in stages.indices {
      guard let lane = lanes[index], index == 0 || lanes[index - 1] != lane else { continue }

      names[stages[index].id] = lane == "split" ? "Split it" : "Do it here"
    }

    return names
  }

  private static func worktree(_ stages: [WorkflowStage], lanes: [String?]) -> Set<String> {
    Set(
      ["here", "split"].flatMap { way in
        let writable = stages.indices.filter { stages[$0].enabled && (lanes[$0] ?? way) == way && !stages[$0].readOnly }
        let end = writable.firstIndex { !stages[$0].skippable } ?? writable.count - 1

        return writable.prefix(end + 1).map { stages[$0].id }
      })
  }
}

private enum StageLine {
  static let gap: (start: CGFloat, end: CGFloat, head: CGFloat) = (10, 7, 8)

  static func next(from: CGPoint, to: CGPoint, forked: Bool) -> (Path, Path) {
    let start = CGPoint(x: from.x + StageBoard.radius + gap.start, y: from.y)
    let tip = CGPoint(x: to.x - StageBoard.radius - gap.end, y: to.y)
    let end = CGPoint(x: tip.x - gap.head, y: tip.y)
    let run: CGFloat = 16
    var points = [start]

    if abs(start.y - end.y) < 1, end.x > start.x {
      points.append(end)
    } else if end.x > start.x + 2 * run {
      let middle = (start.x + end.x) / 2

      points += [CGPoint(x: middle, y: start.y), CGPoint(x: middle, y: end.y), end]
    } else {
      let turn = end.y > start.y ? end.y - (forked ? 96 : 150) : start.y - 150

      points += [
        CGPoint(x: start.x + run, y: start.y), CGPoint(x: start.x + run, y: turn), CGPoint(x: end.x - run, y: turn),
        CGPoint(x: end.x - run, y: end.y), end,
      ]
    }

    return (rounded(points, radius: 12), head(at: tip, pointing: .right))
  }

  static func arc(from: CGPoint, to: CGPoint, lift: CGFloat) -> (Path, Path) {
    let way: CGFloat = to.x >= from.x ? 1 : -1
    let start = CGPoint(x: from.x + way * 12, y: from.y - StageBoard.radius - 3)
    let tip = CGPoint(x: to.x - way * 12, y: to.y - StageBoard.radius)
    let end = CGPoint(x: tip.x, y: tip.y - gap.head - 1)
    var path = Path()

    path.move(to: start)
    path.addCurve(
      to: end, control1: CGPoint(x: start.x, y: start.y - lift), control2: CGPoint(x: end.x, y: end.y - lift))

    return (path, head(at: tip, pointing: .down))
  }

  private enum Pointing { case right, down }

  private static func head(at tip: CGPoint, pointing: Pointing) -> Path {
    Path { path in
      path.move(to: tip)

      if pointing == .right {
        path.addLine(to: CGPoint(x: tip.x - gap.head, y: tip.y - 4.5))
        path.addLine(to: CGPoint(x: tip.x - gap.head, y: tip.y + 4.5))
      } else {
        path.addLine(to: CGPoint(x: tip.x - 4.5, y: tip.y - gap.head))
        path.addLine(to: CGPoint(x: tip.x + 4.5, y: tip.y - gap.head))
      }

      path.closeSubpath()
    }
  }

  private static func rounded(_ points: [CGPoint], radius: CGFloat) -> Path {
    Path { path in
      guard let first = points.first else { return }

      path.move(to: first)

      for index in points.indices.dropFirst().dropLast() {
        path.addArc(tangent1End: points[index], tangent2End: points[index + 1], radius: radius)
      }

      if let last = points.last { path.addLine(to: last) }
    }
  }
}
