import SwiftUI
import VisorKit

struct SplitCard: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  let split: Split
  let close: () -> Void
  @State private var editing = SplitEditing()
  @State private var places = SplitPlaces()
  @State private var workflows: RunWorkflows?
  @State private var adding = false
  @State private var partsHeight: CGFloat = 420
  @FocusState private var focus: SplitField?

  private var home: String? { model.ticket?.repository }
  private var proposed: [SplitLine] { split.proposal?.lines ?? [] }
  private var lines: [SplitLine] { editing.lines(over: proposed) }
  private var members: [LinkMember] { app.group.link?.others ?? [] }

  private var projects: Set<String> { members.isEmpty ? [] : Set(lines.compactMap { $0.project ?? home }) }

  private var held: SplitPlaces.Readiness? {
    for line in lines {
      if let readiness = readiness(of: line), readiness.blocked {
        return .init(text: "\"\(line.title)\" can't start yet. \(readiness.text)", holds: true, blocked: true)
      }
    }

    return lines.lazy.compactMap(readiness).first(where: \.holds)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      header

      parts

      if let problem = editing.problem {
        Text(problem).font(.system(size: 13)).foregroundStyle(Palette.red)
          .padding(.horizontal, DrawerLook.side)
          .padding(.vertical, Space.xs)
      }

      DrawerFooter { footer }.layoutPriority(1)
    }
    .background { SheetKeys(reach: .card) }
    .boardCard()
    .task { if let client = model.client { workflows = try? await RunWorkflows.load(client) } }
    .task { if app.catalog.models.isEmpty { await app.catalog.load() } }
    .task(id: projects) {
      while !Task.isCancelled {
        await places.ask(about: projects, in: model)
        try? await Task.sleep(for: .seconds(15))
      }
    }
    .onDisappear { Task { [editing, model] in await editing.saveNow(in: model) } }
  }

  private var header: some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      HStack(spacing: Space.xs) {
        Image(systemName: "arrow.triangle.branch").font(.system(size: 14, weight: .semibold))
          .foregroundStyle(Palette.accent)
        Text(split.heading).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)
        Spacer(minLength: Space.sm)
        Button("Hide the split", systemImage: "chevron.down", action: close)
          .labelStyle(QuietIconLabel())
          .buttonStyle(QuietButtonStyle())
          .hint("Hide the split")
      }

      if split.chat { Text(Split.chatNote).splitNote() }
    }
    .padding(.horizontal, DrawerLook.side)
    .padding(.vertical, Space.sm)
  }

  private var parts: some View {
    ScrollViewReader { scroll in
      ScrollView {
        VStack(alignment: .leading, spacing: 0) {
          ForEach(Array(lines.enumerated()), id: \.element.id) { index, line in row(line, number: index + 1) }

          if adding {
            SplitNewPart(focus: $focus, add: add) { adding = false }.id(SplitField.newTitle)
          } else if lines.count < SplitLine.limit {
            Button {
              adding = true
            } label: {
              HStack(spacing: 6) {
                Image(systemName: "plus").font(.system(size: 11, weight: .semibold))
                Text("Add a part").font(ChatFont.chip)
              }
              .padding(.horizontal, Space.xs)
              .frame(minHeight: 28)
            }
            .buttonStyle(QuietButtonStyle())
            .padding(.horizontal, -Space.xs)
            .padding(.bottom, Space.sm)
          }
        }
        .padding(.horizontal, DrawerLook.side)
        .onGeometryChange(for: CGFloat.self) {
          $0.size.height
        } action: {
          partsHeight = $0
          if adding { scroll.scrollTo(SplitField.newTitle) }
        }
      }
      .scrollBounceBehavior(.basedOnSize)
    }
    .frame(maxHeight: min(420, partsHeight))
    .scrollEdgeFades()
    .disabled(editing.starting)
  }

  private var footer: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Space.md) {
        hint.frame(minWidth: 240, idealWidth: 240, maxWidth: .infinity, alignment: .leading)
        start
      }

      VStack(alignment: .trailing, spacing: Space.sm) {
        hint.lineLimit(2).help(held?.text ?? "").frame(maxWidth: .infinity, alignment: .leading)
        start
      }
    }
  }

  private var hint: some View {
    Text(held?.text ?? "Or reply to change the split").splitNote(warns: held?.blocked == true)
  }

  private var start: some View {
    Button(split.startLabel(lines.count)) {
      Task {
        if await editing.start(lines, in: model) { close() } else { await places.ask(about: projects, in: model) }
      }
    }
    .buttonStyle(BoardButtonStyle(prominent: true))
    .fixedSize()
    .disabled(editing.starting || held != nil || !lines.allSatisfy(\.complete))
  }

  private func row(_ line: SplitLine, number: Int) -> some View {
    let stops = stops(of: line)

    return SplitPartRow(
      line: line, number: number, removable: lines.count > 1, publishes: stops?.opensPullRequest == true,
      instance: members.first { $0.url == line.instance }?.name, readiness: readiness(of: line), focus: $focus,
      change: { next in change(lines.map { $0.id == next.id ? next : $0 }) },
      remove: { change(lines.filter { $0.id != line.id }) },
      chips: SplitChips(
        line: line, home: home, chat: split.chat, workflows: workflows, stop: stops, members: members, places: places,
        change: { next in change(lines.map { $0.id == next.id ? next : $0 }) }))
  }

  private func readiness(of line: SplitLine) -> SplitPlaces.Readiness? {
    places.readiness(of: line, on: line.project ?? home, among: members)
  }

  private func stops(of line: SplitLine) -> SplitStops? {
    guard split.chat, line.chat != true, line.instance == nil, let project = line.project ?? home else { return nil }

    let workflow = line.workflow ?? app.dashboard?.projects?.first { $0.path == project }?.workflow

    return SplitStops(line, workflow: workflows?.workflow(workflow))
  }

  private func add(title: String, brief: String) {
    let taken = Set(lines.map(\.id) + split.runs.compactMap(\.line))

    change(lines + [SplitLine(id: SplitLine.newId(title, taken: taken), title: title, brief: brief)])
    adding = false
  }

  private func change(_ next: [SplitLine]) { editing.change(to: next, over: proposed, in: model) }
}
