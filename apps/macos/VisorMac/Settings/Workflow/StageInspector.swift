import SwiftUI
import VisorKit

struct StageInspector: View {
  let stages: [WorkflowStage]
  let stage: WorkflowStage
  let councils: [CouncilFile]?
  let pick: (String) -> Void
  let change: ([WorkflowStage]) -> Void
  @State private var wide = true

  private static let wordsWidth: CGFloat = 420
  private static let rulesWidth: CGFloat = 340

  var body: some View {
    let index = stages.index(of: stage.id) ?? 0
    let steps = stages.steps

    VStack(alignment: .leading, spacing: Space.lg) {
      header(index: index, steps: steps)

      notes(index: index)

      Group {
        if wide {
          HStack(alignment: .top, spacing: Space.xxl) {
            words.frame(minWidth: Self.wordsWidth, maxWidth: .infinity)
            rules(index: index).frame(width: Self.rulesWidth)
          }
        } else {
          VStack(alignment: .leading, spacing: Space.xl) {
            words
            rules(index: index)
          }
        }
      }
      .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
      .onGeometryChange(for: Bool.self) { [split = Self.wordsWidth + Self.rulesWidth + Space.xxl] in
        $0.size.width >= split
      } action: {
        wide = $0
      }
    }
    .padding(Space.xl)
    .frame(maxWidth: .infinity, alignment: .leading)
    .deskPanel()
  }

  private func header(index: Int, steps: [Int]) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.md) {
      VStack(alignment: .leading, spacing: Space.xxs) {
        Text(stage.label).font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.text)
        Text("Stage \(steps[index]) of \(steps.max() ?? stages.count)").font(.system(size: 12))
          .foregroundStyle(Palette.muted)
      }

      Spacer(minLength: Space.md)

      HStack(spacing: Space.xs) {
        Button("Move earlier", systemImage: "arrow.left") { change(stages.moving(stage.id, by: -1)) }
          .disabled(!stages.canMove(stage.id, by: -1))
          .hint("Move earlier")
        Button("Move later", systemImage: "arrow.right") { change(stages.moving(stage.id, by: 1)) }
          .disabled(!stages.canMove(stage.id, by: 1))
          .hint("Move later")
      }
      .labelStyle(.iconOnly)

      Button("Duplicate", systemImage: "plus.square.on.square") {
        let copied = stages.duplicating(stage.id)

        change(copied.stages)
        pick(copied.id)
      }
      .disabled(stage.inSplitLane)

      Button("Remove", systemImage: "trash", role: .destructive) {
        let rest = stages.removing(stage.id)

        change(rest)

        if let next = rest.indices.contains(index) ? rest[index] : rest.last { pick(next.id) }
      }
      .disabled(stages.count == 1 || stage.inSplitLane)
    }
    .buttonStyle(BoardButtonStyle())
    .controlSize(.large)
  }

  @ViewBuilder
  private func notes(index: Int) -> some View {
    if stages.firstRunning?.id == stage.id {
      note("Every task starts here, and it can leave out later stages that allow it.")
    }

    if stage.inSplitLane {
      note("The split lane keeps one of each of its stages: turn its Split stage off to stop splitting.")
    }
  }

  private func note(_ text: String) -> some View {
    Label(text, systemImage: "info.circle")
      .font(.system(size: 12))
      .foregroundStyle(Palette.muted)
  }

  // MARK: What the agent is told

  private var words: some View {
    VStack(alignment: .leading, spacing: Space.lg) {
      field("Name") {
        TextField("Name", text: edit(\.name), prompt: Text("Name the stage"))
          .boardField()
          .labelsHidden()
      }

      MarkdownEditor(
        "What the agent is told", text: edit(\.instructions),
        prompt: "What this stage does, and what it hands to the next", limit: WorkflowDraft.instructionsLimit,
        height: .grows(min: 220, max: 560))

      field("Commands that check the work", about: "One per line, like bun run check.") {
        TextEditor(text: commands)
          .boardEditor("bun run check", empty: stage.commands.allSatisfy(\.isEmpty), mono: true)
          .frame(minHeight: 88)
      }
    }
  }

  private var commands: Binding<String> {
    Binding(
      get: { stage.commands.joined(separator: "\n") },
      set: { text in
        change(
          stages.changing(stage.id) { stage in
            stage.commands = text.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
          })
      }
    )
  }

  // MARK: What Visor enforces

  private func rules(index: Int) -> some View {
    VStack(alignment: .leading, spacing: Space.xl) {
      if stage.inSplitLane { kind }

      field("What Visor enforces here") {
        RowGroup(inset: Space.rowX) {
          rule("Run this stage", \.enabled)
          rule("Read-only", about: "No file edits, commands that change things, or worktree.", \.readOnly)
          rule("The first stage can leave it out", \.skippable)
          rule("Wait for approval in Auto", approval)
          rule("Needs a pull request to finish", \.requiresPullRequest)
          rule("Jira tickets can move here", \.movesJira)
        }
      }

      if stage.kind == nil { council }

      returns(index: index)
    }
  }

  private var kind: some View {
    field("What this stage does") {
      VStack(alignment: .leading, spacing: Space.sm) {
        DeskSegments(
          label: "What this stage does",
          selection: Binding(get: { stage.kind }, set: { change(stages.settingKind(stage.id, $0)) }),
          choices: [(WorkflowStage.Kind?.none, "The work itself")]
            + WorkflowStage.Kind.allCases.map { (Optional($0), $0.title) })

        if stage.kind == .runs {
          SheetField(label: "A run hands back after") {
            BoardPicker(
              title: "A run hands back after", selection: edit(\.handsBackAfter),
              choices: [(nil, "The last stage it stands in for")]
                + stages.filter { !$0.inSplitLane }.map { (Optional($0.id), $0.label) })
          }
        }
      }
    }
  }

  private var council: some View {
    field("Council", about: "In Auto it starts by itself.") {
      BoardPicker(title: "Council", selection: edit(\.council), choices: councilChoices)
    }
  }

  private var councilChoices: [(value: String?, name: String)] {
    var choices: [(value: String?, name: String)] = [(nil, "None")]

    choices += (councils ?? []).map { (Optional($0.name), $0.title) }

    if let named = stage.council, councils?.contains(where: { $0.name == named }) != true {
      choices.append((named, councils == nil ? named : "\(named) (missing)"))
    }

    return choices
  }

  private func returns(index: Int) -> some View {
    let choices = stages.returnChoices(index)

    return field("Can go back to") {
      if choices.isEmpty {
        Text("No earlier stage can change files, so there is nothing to go back to.")
          .font(.system(size: 12))
          .foregroundStyle(Palette.muted)
          .fixedSize(horizontal: false, vertical: true)
      } else {
        WrappingRow(spacing: Space.xs) {
          ForEach(choices) { choice in
            let on = stage.returnsTo.contains(choice.id)

            Toggle(
              isOn: Binding(get: { on }, set: { change(stages.settingReturn(stage.id, to: choice.id, $0)) })
            ) {
              Label(choice.label, systemImage: on ? "checkmark" : "arrow.uturn.backward")
            }
            .toggleStyle(BoardChipToggleStyle())
          }
        }
      }
    }
  }

  private var approval: Binding<Bool> {
    Binding(
      get: { stage.requiresApproval == true },
      set: { on in change(stages.changing(stage.id) { $0.requiresApproval = on }) }
    )
  }

  private func rule(_ title: String, about: String? = nil, _ path: WritableKeyPath<WorkflowStage, Bool>) -> some View {
    rule(title, about: about, edit(path))
  }

  private func rule(_ title: String, about: String? = nil, _ on: Binding<Bool>) -> some View {
    Toggle(isOn: on) {
      Text(title).font(.system(size: 13))

      if let about { Text(about).font(.system(size: 11)).foregroundStyle(Palette.muted) }
    }
    .toggleStyle(SettingsRowSwitch())
    .padding(.horizontal, Space.rowX)
    .padding(.vertical, 10)
  }

  private func field(_ title: String, about: String? = nil, @ViewBuilder content: () -> some View) -> some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(alignment: .firstTextBaseline) {
        Text(title).heading(.section)
        Spacer(minLength: Space.xs)

        if let about { Text(about).font(.system(size: 11)).foregroundStyle(Palette.dim) }
      }

      content()
    }
  }

  private func edit<Value>(_ path: WritableKeyPath<WorkflowStage, Value>) -> Binding<Value> {
    Binding(
      get: { stage[keyPath: path] },
      set: { value in change(stages.changing(stage.id) { $0[keyPath: path] = value }) }
    )
  }
}
