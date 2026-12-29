import SwiftUI
import VisorKit

struct SetupFlow: View {
  private static let shortest: CGFloat = 680

  @Environment(AppModel.self) private var app
  @Environment(\.desktopLayout) private var desktopLayout
  let snapshot: SettingsSnapshot
  let finished: (SettingsSnapshot) -> Void
  @State private var current = 0
  @State private var reached = 0
  @State private var busy = false
  @State private var draft = SetupDraft()
  @State private var logins = ModelLogins()
  @State private var room = CGSize(width: 1440, height: 900)
  @State private var needed = Self.shortest
  @State private var scroll = ScrollPosition(edge: .top)

  var body: some View {
    let step = SetupStep.allCases[current]

    VStack(spacing: 0) {
      progress.padding(.horizontal, Space.pageMargin).padding(.bottom, Space.xxl)

      ScrollView {
        VStack(spacing: 0) {
          header(step)

          SetupStepBody(step: step, draft: draft, logins: logins) {
            go(to: place(of: $0))
          }
          .frame(maxWidth: desktopLayout.page)
          .id(step)
          .transition(.opacity)
        }
        .padding(.horizontal, Space.pageMargin)
        .frame(maxWidth: .infinity)
        .onGeometryChange(for: CGFloat.self) {
          $0.size.height
        } action: {
          needed = $0
        }
      }
      .scrollPosition($scroll)
      .scrollIndicators(.never)
      .scrollBounceBehavior(.basedOnSize)
      .scrollEdgeFades()
      .frame(maxHeight: max(needed, Self.shortest))

      footer(step)
        .frame(maxWidth: desktopLayout.page)
        .padding(.horizontal, Space.pageMargin)
        .padding(.top, Space.xl)
    }
    .padding(.vertical, Space.xl)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .onGeometryChange(for: CGSize.self) {
      $0.size
    } action: {
      room = $0
    }
    .toolbar(removing: .title)
    .disabled(busy)
    .animation(.smooth(duration: 0.25), value: current)
    .onAppear {
      if SetupProgress.rerunning(snapshot) { reached = SetupStep.allCases.count - 1 }

      draft.name = app.owner?.name ?? ""
    }
    .task { await logins.load(app) }
    .task { await draft.settings.load(app.queries) }
  }

  private func header(_ step: SetupStep) -> some View {
    let eye: CGFloat = room.height < 760 ? 88 : 120

    return VStack(spacing: Space.sm) {
      MascotMark().frame(width: eye, height: eye).padding(.bottom, Space.sm)

      Text(step.heading).font(.desk(.hero, weight: .semibold)).foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)

      Text(step.lead).font(.desk(.reading)).foregroundStyle(Palette.muted).multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: 620)
    }
    .padding(.bottom, Space.xxl)
  }

  private var progress: some View {
    let steps = SetupStep.allCases
    let named = room.width >= desktopLayout.page + Space.pageMargin * 2

    return StepRow(steps: steps, current: steps[current], finished: { place(of: $0) < reached }) { index, step in
      Button {
        go(to: index)
      } label: {
        HStack(spacing: Space.xs) {
          StepMarker(mark: mark(index))

          if named || index == current {
            Text(step.title).font(.desk(.row, weight: index == current ? .semibold : .regular))
              .foregroundStyle(index <= reached ? Palette.text : Palette.dim)
          }
        }
        .contentShape(.rect)
      }
      .buttonStyle(StepNameStyle())
      .disabled(index > reached)
      .help(step.title)
      .accessibilityLabel("\(step.title), step \(index + 1) of \(steps.count)")
      .accessibilityAddTraits(index == current ? .isSelected : [])
    } badge: { _ in
    }
    .frame(maxWidth: desktopLayout.page)
  }

  private func mark(_ index: Int) -> StepMark {
    if index == current { return .current(Palette.accent, .number(index + 1)) }

    return index <= reached ? .done : .waiting(index + 1)
  }

  private func place(of step: SetupStep) -> Int { SetupStep.allCases.firstIndex(of: step) ?? 0 }

  private func footer(_ step: SetupStep) -> some View {
    HStack(spacing: Space.sm) {
      Text("Step \(current + 1) of \(SetupStep.allCases.count)").font(.desk(.body)).foregroundStyle(Palette.dim)

      Spacer()

      if busy { LoadingRing(size: .small) }

      if current > 0 {
        Button {
          go(to: current - 1)
        } label: {
          Label("Back", systemImage: "arrow.left")
        }
        .buttonStyle(BoardButtonStyle())
        .keyboardShortcut(.leftArrow, modifiers: .command)
      }

      if let skip = step.skip, !nothingToConnect(step) {
        Button(skip) { self.skip() }.buttonStyle(BoardButtonStyle())
      }

      Button {
        if nothingToConnect(step) { skip() } else { Task { await next(step) } }
      } label: {
        Label(onward(step), systemImage: step == .done ? "sparkles" : "arrow.right").labelStyle(TrailingIconLabel())
      }
      .buttonStyle(BoardButtonStyle(prominent: true))
      .keyboardShortcut(step == .jira ? nil : .defaultAction)
    }
  }

  private func nothingToConnect(_ step: SetupStep) -> Bool {
    step == .jira && app.queries[JiraService.connection].value?.connected == false
  }

  private func onward(_ step: SetupStep) -> String {
    let words = SetupWords.shared

    return switch step {
    case .done: words.ready.start
    case .models where logins.status.value?.usable == false: words.onward.withoutModel
    case .skills: words.onward.skills(draft.skillsToInstall.count)
    case .jira where nothingToConnect(step): step.skip ?? words.onward.next
    default: words.onward.next
    }
  }

  private func skip() {
    draft.settings.discard()
    go(to: current + 1)
  }

  private func go(to index: Int) {
    guard index >= 0, index <= reached || index == current + 1 else { return }

    current = index
    reached = max(reached, index)
    scroll.scrollTo(edge: .top)
  }

  private func next(_ step: SetupStep) async {
    busy = true
    defer { busy = false }

    guard await draft.save(step, logins: logins, app: app) else { return }

    if step != .done { return go(to: current + 1) }

    try? await app.client?.refreshSetup()

    guard let marked = await app.attempt("Couldn't finish setup", SetupService.mark(done: true)) else { return }

    finished(marked)

    #if DEBUG
      if DemoMode.server != nil { return }
    #endif

    await Notifications.requestPermission()
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI's plain button style fades a disabled label, and WCAG asks for 4.5:1
/// Keeps the names of steps still ahead as readable as the rest, though they can't be clicked yet.
private struct StepNameStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.opacity(configuration.isPressed ? 0.7 : 1)
  }
}

private struct TrailingIconLabel: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: Space.xs) {
      configuration.title
      configuration.icon
    }
  }
}
