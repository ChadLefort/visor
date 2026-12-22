import SwiftUI
import VisorKit

struct InstructionsScopePicker: View {
  @Binding var project: String?
  let projects: [Project]
  let settings: Cached<SettingsSnapshot>

  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Space.md) {
        scopes
        Spacer(minLength: 0)
        ProjectInstructionsLimitButton(settings: settings)
      }

      VStack(alignment: .leading, spacing: Space.xs) {
        ScrollView(.horizontal) { scopes }.scrollIndicators(.never)
        ProjectInstructionsLimitButton(settings: settings)
      }
    }
  }

  private var scopes: some View {
    DeskSegments(
      label: "Projects",
      selection: $project,
      choices: [(nil, "All projects")] + projects.map { ($0.path, $0.name) },
      tabs: true
    )
  }
}

private struct ProjectInstructionsLimitButton: View {
  @Environment(AppModel.self) private var app
  let settings: Cached<SettingsSnapshot>
  @State private var open = false
  @State private var dragged: Int?

  private static var budget: MemoryBudget { .projectInstructions }

  private var saved: Int? {
    settings.value.flatMap { Self.budget.saved(in: $0.settings) }
  }

  private var value: Int { dragged ?? saved ?? Self.budget.fallback }

  var body: some View {
    Button {
      open.toggle()
    } label: {
      Text("Project files load up to \(value.formatted()) characters")
        .font(.system(size: 13))
        .padding(.horizontal, Space.sm)
        .frame(height: 32)
    }
    .buttonStyle(QuietButtonStyle(selected: open))
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      popover
    }
  }

  private var popover: some View {
    PopoverPanel(width: 420) {
      VStack(alignment: .leading, spacing: Space.md) {
        Text(
          "How much of each project's AGENTS.md or CLAUDE.md Visor reads into a prompt. Longer files are cut at this length; the files themselves never change."
        )
        .font(.system(size: 13))
        .foregroundStyle(Palette.muted)
        .fixedSize(horizontal: false, vertical: true)

        VStack(alignment: .leading, spacing: Space.xs) {
          HStack(spacing: Space.xs) {
            Text(Self.budget.label)
              .font(.system(size: 13, weight: .medium))
              .foregroundStyle(Palette.text)
            Spacer(minLength: 0)
            BudgetReset(title: "Reset to default", saved: saved, save: save)
          }

          BudgetSlider(budget: Self.budget, saved: saved, dragged: $dragged, width: 320, save: save)

          Text(BudgetSlider.caption(Self.budget, shown: value, fallbackName: "Default"))
            .font(.system(size: 12))
            .foregroundStyle(Palette.dim)
            .monospacedDigit()
        }
      }
      .padding(Space.sm)
    }
  }

  private func save(_ next: Int?) async {
    let change = SettingsService.change([Self.budget.key: next.map { .number(Double($0)) }])

    _ = await app.attempt("Couldn't change the project instructions length", change)
  }
}
