import SwiftUI
import VisorKit

struct SetupFlow: View {
  private static let column: CGFloat = 920

  @Environment(AppModel.self) private var app
  let snapshot: SettingsSnapshot
  let finished: (SettingsSnapshot) -> Void
  @State private var current = 0
  @State private var reached = 0
  @State private var busy = false
  @State private var draft = SetupDraft()
  @State private var logins = ModelLogins()
  @State private var room = CGSize(width: 1440, height: 900)

  var body: some View {
    let step = SetupStep.allCases[current]

    VStack(spacing: 0) {
      Spacer(minLength: Space.xl)

      progress.padding(.horizontal, Space.pageMargin).padding(.bottom, Space.xxxl)

      HuggingScroll {
        ScrollView {
          VStack(spacing: 0) {
            header(step)

            SetupStepBody(step: step, draft: draft, logins: logins) {
              go(to: place(of: $0))
            }
            .frame(maxWidth: Self.column)
            .id(step)
            .transition(.opacity)
          }
          .padding(.horizontal, Space.pageMargin)
          .frame(maxWidth: .infinity)
        }
        .scrollEdgeFades()
      }
      .layoutPriority(1)

      footer(step)
        .frame(maxWidth: Self.column)
        .padding(.horizontal, Space.pageMargin)
        .padding(.top, Space.xl)

      Spacer(minLength: Space.xl)
    }
    .onGeometryChange(for: CGSize.self) {
      $0.size
    } action: {
      room = $0
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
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

      Text(step.heading).font(.system(size: 28, weight: .semibold)).foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)

      Text(step.lead).font(.system(size: 15)).foregroundStyle(Palette.muted).multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: 620)
    }
    .padding(.bottom, Space.xxl)
  }

  private var progress: some View {
    let steps = SetupStep.allCases
    let named = room.width >= Self.column + Space.pageMargin * 2

    return StepRow(steps: steps, current: steps[current], finished: { place(of: $0) < reached }) { index, step in
      Button {
        go(to: index)
      } label: {
        HStack(spacing: Space.xs) {
          StepMarker(mark: mark(index))

          if named || index == current {
            Text(step.title).font(.system(size: 14, weight: index == current ? .semibold : .regular))
              .foregroundStyle(index <= reached ? Palette.text : Palette.dim)
          }
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .disabled(index > reached)
      .help(step.title)
      .accessibilityLabel("\(step.title), step \(index + 1) of \(steps.count)")
      .accessibilityAddTraits(index == current ? .isSelected : [])
    } badge: { _ in
    }
    .frame(maxWidth: Self.column)
  }

  private func mark(_ index: Int) -> StepMark {
    if index == current { return .current(Palette.accent, .number(index + 1)) }

    return index <= reached ? .done : .waiting(index + 1)
  }

  private func place(of step: SetupStep) -> Int { SetupStep.allCases.firstIndex(of: step) ?? 0 }

  private func footer(_ step: SetupStep) -> some View {
    HStack(spacing: Space.sm) {
      Text("Step \(current + 1) of \(SetupStep.allCases.count)").font(.system(size: 13)).foregroundStyle(Palette.dim)

      Spacer()

      if busy { LoadingRing(size: .small) }

      if current > 0 {
        Button {
          go(to: current - 1)
        } label: {
          Label("Back", systemImage: "arrow.left")
        }
        .buttonStyle(BoardButtonStyle(height: 40))
        .keyboardShortcut(.leftArrow, modifiers: .command)
      }

      if let skip = step.skip {
        Button(skip) {
          draft.settings.discard()
          go(to: current + 1)
        }
        .buttonStyle(BoardButtonStyle(height: 40))
      }

      Button {
        Task { await next(step) }
      } label: {
        Label(step == .done ? "Start using Visor" : "Continue", systemImage: step == .done ? "sparkles" : "arrow.right")
          .labelStyle(TrailingIconLabel())
      }
      .buttonStyle(BoardButtonStyle(prominent: true, height: 40))
      .keyboardShortcut(.defaultAction)
    }
  }

  private func go(to index: Int) {
    guard index >= 0, index <= reached || index == current + 1 else { return }

    current = index
    reached = max(reached, index)
  }

  private func next(_ step: SetupStep) async {
    busy = true
    defer { busy = false }

    guard await draft.save(step, logins: logins, app: app) else { return }

    if step != .done { return go(to: current + 1) }

    try? await app.client?.refreshSetup()

    if let marked = await app.attempt("Couldn't finish setup", SetupService.mark(done: true)) { finished(marked) }
  }
}

private struct HuggingScroll: Layout {
  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let whole = subviews.first?.sizeThatFits(ProposedViewSize(width: proposal.width, height: nil)) ?? .zero

    return CGSize(width: whole.width, height: min(whole.height, proposal.height ?? .infinity))
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(bounds.size))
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
