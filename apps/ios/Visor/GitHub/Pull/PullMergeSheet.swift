import SwiftUI
import VisorKit

struct PullMergeSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let plan: PullMergePlan
  let merged: (GithubMergeOutcome) async -> Void
  @State private var form = PullMergeForm()

  private var pull: GithubPull { plan.pull }
  private var merge: GithubMerge { plan.merge }
  private var readiness: GithubMergeReadiness { plan.readiness }
  private var chosen: GithubMergeMethod? { form.chosen(plan) }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          Label(
            readiness.reason ?? "Ready to merge.", systemImage: readiness.reason == nil ? "checkmark.circle" : "clock"
          )
          .foregroundStyle(readiness.reason == nil ? Palette.green : Palette.yellow)

          if readiness.skippable {
            Toggle("Merge without waiting for requirements", isOn: $form.bypass).tint(Palette.red)
          }

          if plan.moved {
            Label("A new commit came in. Close this and look at it first.", systemImage: "exclamationmark.triangle")
              .foregroundStyle(Palette.yellow)
          } else if merge.status == .unstable {
            Label("Some checks are failing, though none are required.", systemImage: "exclamationmark.triangle")
              .foregroundStyle(Palette.yellow)
          }
        } footer: {
          Text(plan.summary)
        }
        .listRowBackground(Palette.panel)

        if plan.stacked { partsSection }

        if merge.choices.count > 1 {
          Picker("Merge method", selection: Binding(get: { chosen }, set: { form.method = $0 })) {
            ForEach(merge.choices) { Text($0.label).tag(Optional($0)) }
          }
          .pickerStyle(.inline)
          .listRowBackground(Palette.panel)
        }

        if let problem = form.problem {
          Label(problem, systemImage: "exclamationmark.triangle.fill").foregroundStyle(Palette.red)
            .listRowBackground(Palette.panel)
        }
      }
      .formStyle(.grouped)
      .listScreen()
      .navigationTitle(
        plan.stacked ? "Merge \(plan.parts.count) pull requests?" : "Merge \(pull.number.issueReference)?"
      )
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button(chosen?.label ?? "Merge", role: form.bypass ? .destructive : nil) { Task { await send() } }
            .glassButton(prominent: true)
            .disabled(!form.ready(plan))
            .accessibilityIdentifier("pull-merge-confirm")
        }
      }
      .interactiveDismissDisabled(form.sending)
    }
    .drawer()
  }

  private var partsSection: some View {
    Section("Pull requests") {
      ForEach(plan.parts) { part in
        HStack(spacing: 8) {
          Text(part.number.issueReference).font(.mono(13)).foregroundStyle(Palette.dim)
          Text(part.title).foregroundStyle(Palette.text).lineLimit(1)
        }
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func send() async {
    await form.send(plan, app) { outcome in
      dismiss()
      await merged(outcome)
    }
  }
}
