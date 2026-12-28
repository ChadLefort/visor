import SwiftUI
import VisorKit

enum CouncilField: Hashable {
  case request
  case focus(String)
}

struct CouncilCard: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  let proposal: CouncilProposal
  let close: () -> Void
  @State private var editing = ProposalEditing<CouncilEdit>()
  @State private var agents: [String] = []
  @State private var dismissing = false
  @FocusState private var focus: CouncilField?

  private var proposed: CouncilEdit { CouncilEdit(proposal) }
  private var edit: CouncilEdit { editing.edit(over: proposed) }
  private var lineup: CouncilLineup { edit.lineup }

  var body: some View {
    ProposalCard(
      title: "Council: \(proposal.council)", symbol: "person.3", hides: "Hide the council",
      problem: edit.problem ?? editing.problem, busy: editing.starting || dismissing, close: close
    ) {
      HStack(spacing: Space.xs) {
        Text(lineup.modeLabel).font(.desk(.caption, weight: .semibold)).foregroundStyle(Palette.muted)
          .padding(.horizontal, 7).padding(.vertical, 2)
          .background(Palette.panelLight, in: .capsule)
        Text(proposal.path).font(.system(size: 12, design: .monospaced)).foregroundStyle(Palette.dim)
          .lineLimit(1).truncationMode(.middle)
      }

      ForEach(Array((proposal.notes ?? []).filter { $0.slot == nil }.enumerated()), id: \.offset) { _, left in
        Text(left.note).proposalNote()
      }
    } rows: {
      rows
    } foot: {
      HStack(spacing: Space.sm) {
        Spacer(minLength: 0)
        Button("Dismiss", action: dismiss).buttonStyle(BoardButtonStyle()).disabled(dismissing)
        Button(lineup.startLabel) { Task { if await editing.start(edit, in: model) { close() } } }
          .buttonStyle(BoardButtonStyle(prominent: true))
          .disabled(editing.starting || dismissing || edit.problem != nil || !proposal.problems.isEmpty)
      }
    }
    .onExitCommand { focus = nil }
    .task { if app.catalog.models.isEmpty { await app.catalog.load() } }
    .task { agents = (try? await model.client?.agentDefinitions(in: model.key))?.map(\.name) ?? [] }
    .onDisappear { Task { [editing, model] in await editing.saveNow(in: model) } }
  }

  @ViewBuilder private var rows: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Text("Request").councilHeading()
      ProposalField(
        prompt: "What the council works on",
        text: Binding(
          get: { edit.request }, set: { request in if request != edit.request { change { $0.request = request } } }),
        field: CouncilField.request, focus: $focus, label: "Request", multiline: true)
    }
    .padding(.bottom, Space.md)

    ForEach(CouncilLineup.Part.allCases, id: \.self, content: section)

    if lineup.makesChanges { applySection }

    Toggle(
      "Give reviewers a short digest of this conversation",
      isOn: Binding(get: { lineup.digest }, set: { digest in change { $0.lineup.digest = digest } })
    )
    .toggleStyle(BoardCheckStyle())
    .font(.desk(.row))
    .padding(.vertical, Space.sm)
  }

  private func section(_ part: CouncilLineup.Part) -> some View {
    let slots = lineup[part]

    return VStack(alignment: .leading, spacing: 0) {
      Text(part.role.heading).councilHeading().padding(.bottom, Space.xs)

      ForEach(Array(slots.enumerated()), id: \.element.id) { index, slot in
        CouncilSlotRow(
          name: part.role.title(index + 1), slot: slot, agents: agents, copies: lineup.copiesLimit(part, slot.id),
          problem: problem(of: slot), note: note(of: slot), focus: $focus,
          change: { next in change { $0.lineup.change(part, to: next) } },
          remove: slots.count > 1 ? { change { $0.lineup.remove(part, slot.id) } } : nil)
      }

      if lineup.canAdd(part) {
        AddRowButton(title: part == .workers ? "Add a worker" : "Add a reviewer") { change { $0.lineup.add(part) } }
      }
    }
    .padding(.bottom, Space.md)
  }

  private var applySection: some View {
    VStack(alignment: .leading, spacing: 0) {
      Text(CouncilMember.Role.apply.heading).councilHeading().padding(.bottom, Space.xs)

      if let apply = lineup.apply {
        CouncilSlotRow(
          name: CouncilMember.Role.apply.title(1), slot: apply, agents: agents, copies: nil,
          problem: problem(of: apply), note: note(of: apply), focus: $focus,
          change: { next in change { $0.lineup.changeApply(to: next) } },
          remove: { change { $0.lineup.removeApply() } })
      } else {
        AddRowButton(title: "Add an Apply agent") { change { $0.lineup.addApply() } }
      }
    }
    .padding(.bottom, Space.md)
  }

  private func note(of slot: CouncilSlot) -> String? { proposal.notes?.first { $0.slot == slot.id }?.note }

  private func problem(of slot: CouncilSlot) -> String? { proposal.problems.first { $0.slot == slot.id }?.problem }

  private func change(_ update: (inout CouncilEdit) -> Void) {
    var next = edit

    update(&next)
    editing.change(to: next, over: proposed, in: model)
  }

  private func dismiss() {
    guard let client = model.client else { return }

    dismissing = true
    editing.discard()

    Task { [key = model.key, id = proposal.id] in
      defer { dismissing = false }

      let dismissed: Void? = await app.attempt("Couldn't dismiss the \(proposal.council) council", on: client) {
        try await $0.dismissCouncil(id, in: key)
      }

      if dismissed != nil { close() }
    }
  }
}

private struct CouncilSlotRow: View {
  @Environment(ConversationModel.self) private var model
  let name: String
  let slot: CouncilSlot
  let agents: [String]
  let copies: Int?
  let problem: String?
  let note: String?
  let focus: FocusState<CouncilField?>.Binding
  let change: (CouncilSlot) -> Void
  let remove: (() -> Void)?
  @State private var showsFocus = false

  private let rowHeight: CGFloat = 32

  private var choices: [String] {
    guard let agent = slot.agent, !agents.contains(agent) else { return agents }

    return [agent] + agents
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(alignment: .top, spacing: Space.sm) {
        WrappingRow(spacing: 6) {
          Text(name).font(.desk(.row, weight: .semibold)).foregroundStyle(Palette.text)
            .frame(minWidth: 76, minHeight: rowHeight, alignment: .leading)

          ChoiceChip(title: "Agent for \(name)", symbol: "person", name: slot.agent ?? "General helper") {
            Picker("Agent for \(name)", selection: field(\.agent)) {
              Text("General helper").tag(String?.none)
              ForEach(choices, id: \.self) { Text($0).tag(Optional($0)) }
            }
          }
          .frame(minHeight: rowHeight)

          ModelChips(
            model: slot.model, unset: "Default model", label: "Model for \(name)",
            inVm: model.ticket?.worksInVm == true
          ) {
            field(\.model).wrappedValue = $0
          }
          .frame(minHeight: rowHeight)

          if let copies {
            BoardStepper("Copies of \(name)", value: field(\.count), in: 1...max(1, copies)) {
              Text(slot.count == 1 ? "1 copy" : "\(slot.count) copies").frame(minWidth: 58)
            }
          }
        }
        .buttonStyle(.plain)
        .frame(maxWidth: .infinity, alignment: .leading)

        Button("Remove \(name)", systemImage: "xmark") { remove?() }
          .labelStyle(QuietIconLabel())
          .buttonStyle(QuietButtonStyle())
          .disabled(remove == nil)
          .frame(minHeight: rowHeight)
          .hint("Remove \(name)")
      }

      if copies != nil {
        FoldButton(title: "Focus", open: $showsFocus)

        if showsFocus {
          ProposalField(
            prompt: "What this one pays most attention to",
            text: Binding(
              get: { slot.focus ?? "" }, set: { if $0 != slot.focus ?? "" { field(\.focus).wrappedValue = $0 } }),
            field: CouncilField.focus(slot.id), focus: focus, label: "Focus for \(name)", multiline: true)
        }
      }

      if let text = problem ?? note { Text(text).proposalNote(warns: problem != nil) }
    }
    .padding(.vertical, Space.sm)
    .cardHairline()
  }

  private func field<Value>(_ path: WritableKeyPath<CouncilSlot, Value>) -> Binding<Value> {
    Binding(
      get: { slot[keyPath: path] },
      set: { value in
        var next = slot

        next[keyPath: path] = value
        change(next)
      })
  }
}

extension View {
  fileprivate func councilHeading() -> some View {
    font(.desk(.body, weight: .semibold))
      .foregroundStyle(Palette.muted)
      .accessibilityAddTraits(.isHeader)
  }
}
