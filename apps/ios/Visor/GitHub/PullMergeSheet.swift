import SwiftUI
import VisorKit

struct PullMergeChoice: Identifiable {
  let head: String

  var id: String { head }
}

struct PullMergeSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let repository: String
  let detail: GithubPullDetail
  let merge: GithubMerge
  let choice: PullMergeChoice
  let merged: (GithubMergeOutcome) async -> Void
  @State private var method: GithubMergeMethod?
  @State private var bypass = false
  @State private var sending = false
  @State private var problem: String?

  private var pull: GithubPull { detail.pull }
  private var parts: [GithubStack.Part] { GithubMerge.parts(of: pull.number, in: detail.stack) }
  private var stacked: Bool { parts.count > 1 }

  private var readiness: GithubMergeReadiness {
    merge.readiness(number: pull.number, draft: pull.draft, base: pull.base, parts: parts)
  }

  private var chosen: GithubMergeMethod? { method ?? merge.preferredChoice }
  private var moved: Bool { merge.head != choice.head }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          Label(
            readiness.reason ?? "Ready to merge.", systemImage: readiness.reason == nil ? "checkmark.circle" : "clock"
          )
          .foregroundStyle(readiness.reason == nil ? Palette.green : Palette.yellow)

          if readiness.skippable {
            Toggle("Merge without waiting for requirements", isOn: $bypass).tint(Palette.red)
          }

          if moved {
            Label("A new commit came in. Close this and look at it first.", systemImage: "exclamationmark.triangle")
              .foregroundStyle(Palette.yellow)
          } else if merge.status == .unstable {
            Label("Some checks are failing, though none are required.", systemImage: "exclamationmark.triangle")
              .foregroundStyle(Palette.yellow)
          }
        } footer: {
          Text(summary)
        }
        .listRowBackground(Palette.panel)

        if stacked { partsSection }

        if merge.choices.count > 1 {
          Picker("Merge method", selection: Binding(get: { chosen }, set: { method = $0 })) {
            ForEach(merge.choices) { Text($0.label).tag(Optional($0)) }
          }
          .pickerStyle(.inline)
          .listRowBackground(Palette.panel)
        }

        if let problem {
          Label(problem, systemImage: "exclamationmark.triangle.fill").foregroundStyle(Palette.red)
            .listRowBackground(Palette.panel)
        }
      }
      .listScreen()
      .navigationTitle(stacked ? "Merge \(parts.count) pull requests?" : "Merge \(pull.number.issueReference)?")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button(chosen?.label ?? "Merge", role: bypass ? .destructive : nil) { Task { await send() } }
            .buttonStyle(.glassProminent)
            .disabled(sending || moved || chosen == nil || !readiness.allows(bypass: bypass))
            .accessibilityIdentifier("pull-merge-confirm")
        }
      }
      .interactiveDismissDisabled(sending)
    }
    .presentationDetents([.medium, .large])
  }

  private var summary: String {
    stacked
      ? "Merges them into \(detail.stack?.base ?? pull.base) on GitHub from the bottom up, stopping at the first one a rule blocks."
      : "Merges \(pull.branch) into \(pull.base) on GitHub."
  }

  private var partsSection: some View {
    Section("Pull requests") {
      ForEach(parts) { part in
        HStack(spacing: 8) {
          Text(part.number.issueReference).font(.mono(13)).foregroundStyle(Palette.dim)
          Text(part.title).foregroundStyle(Palette.text).lineLimit(1)
        }
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func send() async {
    guard let client = app.client, let chosen else { return }

    sending = true
    problem = nil

    defer { sending = false }

    let skips = readiness.skippable && bypass

    do {
      let outcome = try await client.mergePull(
        repository, pull.number, method: chosen, head: choice.head, bypass: skips)

      dismiss()
      await merged(outcome)
    } catch {
      problem = VisorError.reaching(client.host, failed: error)?.message
    }
  }
}
