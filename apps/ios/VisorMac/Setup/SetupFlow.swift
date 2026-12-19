import SwiftUI
import VisorKit

struct SetupFlow: View {
  private static let column: CGFloat = 880

  @Environment(AppModel.self) private var app
  let snapshot: SettingsSnapshot
  let finished: (SettingsSnapshot) -> Void
  @State private var current = 0
  @State private var reached = 0
  @State private var busy = false
  @State private var draft = SetupDraft()
  @State private var logins = ModelLogins()
  @State private var height: CGFloat = 900
  @State private var contentHeight: CGFloat = 0

  var body: some View {
    let step = SetupStep.allCases[current]

    VStack(spacing: 0) {
      Spacer(minLength: Space.xl)

      progress.padding(.horizontal, Space.pageMargin).padding(.bottom, Space.xxxl)

      ScrollView {
        VStack(spacing: 0) {
          header(step)

          SetupStepBody(step: step, draft: draft, logins: logins) {
            go(to: SetupStep.allCases.firstIndex(of: $0) ?? 0)
          }
          .frame(maxWidth: Self.column)
          .id(step)
          .transition(.opacity)
        }
        .padding(.horizontal, Space.pageMargin)
        .frame(maxWidth: .infinity)
        .onGeometryChange(for: CGFloat.self) {
          $0.size.height
        } action: {
          contentHeight = $0
        }
      }
      .frame(maxHeight: contentHeight)

      footer(step)
        .frame(maxWidth: Self.column)
        .padding(.horizontal, Space.pageMargin)
        .padding(.top, Space.xl)

      Spacer(minLength: Space.xl)
    }
    .onGeometryChange(for: CGFloat.self) {
      $0.size.height
    } action: {
      height = $0
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .toolbar(removing: .title)
    .disabled(busy)
    .animation(.smooth(duration: 0.25), value: current)
    .onAppear {
      if SetupProgress.rerunning(snapshot) { reached = SetupStep.allCases.count - 1 }

      #if DEBUG
        // oxlint-disable-next-line visor/comments -- -setupStep is passed by the screenshot capture tooling
        // For screenshots: `-setupStep N` opens on step N, counted from 1, with the steps before it reached.
        let asked = UserDefaults.standard.integer(forKey: "setupStep") - 1

        if SetupStep.allCases.indices.contains(asked) {
          current = asked
          reached = max(reached, asked)
        }
      #endif

      draft.name = app.owner?.name ?? ""
    }
    .task { await logins.load(app) }
  }

  private func header(_ step: SetupStep) -> some View {
    let eye: CGFloat = height < 760 ? 88 : 120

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
    HStack(spacing: Space.xs) {
      ForEach(Array(SetupStep.allCases.enumerated()), id: \.element) { index, step in
        Button {
          go(to: index)
        } label: {
          VStack(alignment: .leading, spacing: Space.xs) {
            Capsule()
              .fill(index <= reached ? Palette.accent.opacity(index == current ? 1 : 0.55) : Palette.text.opacity(0.1))
              .frame(height: 4)

            Text(step.title).font(.system(size: 13, weight: index == current ? .semibold : .medium))
              .foregroundStyle(index == current ? Palette.text : index <= reached ? Palette.muted : Palette.dim)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .disabled(index > reached)
        .accessibilityLabel("\(step.title), step \(index + 1) of \(SetupStep.allCases.count)")
        .accessibilityAddTraits(index == current ? .isSelected : [])
      }
    }
    .frame(maxWidth: Self.column)
  }

  private func footer(_ step: SetupStep) -> some View {
    HStack(spacing: Space.sm) {
      Text("Step \(current + 1) of \(SetupStep.allCases.count)").font(.system(size: 13)).foregroundStyle(Palette.dim)

      Spacer()

      if busy { ProgressView().controlSize(.small) }

      if current > 0 {
        Button {
          go(to: current - 1)
        } label: {
          Label("Back", systemImage: "arrow.left")
        }
        .buttonStyle(BoardButtonStyle(height: 40))
        .keyboardShortcut(.leftArrow, modifiers: .command)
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

    guard await draft.save(step, app: app) else { return }

    if step != .done { return go(to: current + 1) }

    await app.attempt("Couldn't finish setup") { client in
      try? await client.refreshSetup()
      finished(try await client.markSetup(done: true, in: try await client.settings()))
    }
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
