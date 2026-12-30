import SwiftUI
import VisorKit

struct LabelPill: View {
  let label: GithubLabel

  var body: some View {
    HStack(spacing: 4) {
      Circle().fill(label.color.flatMap { Color(hexString: $0) } ?? Palette.dim).frame(width: 7, height: 7)
      Text(label.name).lineLimit(1)
    }
    .font(.caption2)
    .foregroundStyle(Palette.muted)
    .padding(.horizontal, 7)
    .padding(.vertical, 2)
    .background(Palette.panelLight, in: .capsule)
    .fixedSize()
  }
}

struct PullLabelsSection: View {
  let repository: String
  let detail: GithubPullDetail
  let changed: () async -> Void
  @State private var editing = false

  private var labels: [GithubLabel] { detail.pull.labels }

  var body: some View {
    if !labels.isEmpty || detail.labelable == true {
      HStack {
        Text("Labels")
        Spacer()

        if detail.labelable == true {
          Button("Edit") { editing = true }
            .font(.subheadline)
            .buttonStyle(.borderless)
            .foregroundStyle(Palette.accent)
            .accessibilityLabel("Edit labels")
        }
      }
      .cardTitle()
      .sheet(isPresented: $editing) {
        PullLabelsSheet(repository: repository, number: detail.pull.number, labels: labels, changed: changed)
      }

      SwipeCard(inset: 16) {
        if labels.isEmpty {
          Text("None yet.").foregroundStyle(Palette.dim).cardRowSurface()
        } else {
          WrappingRow(spacing: 6) { ForEach(labels, id: \.name) { LabelPill(label: $0) } }.cardRowSurface()
        }
      }
    }
  }
}

struct PullLabelsSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let changed: () async -> Void
  @State private var labels: PullLabelPicks

  init(repository: String, number: Int, labels: [GithubLabel], changed: @escaping () async -> Void) {
    self.changed = changed
    _labels = State(initialValue: PullLabelPicks(repository: repository, number: number, labels: labels))
  }

  var body: some View {
    NavigationStack {
      List {
        ForEach(labels.shown, id: \.name) { label in
          Button {
            Task { await toggle(label) }
          } label: {
            HStack(spacing: 10) {
              VStack(alignment: .leading, spacing: 4) {
                LabelPill(label: label)

                if let about = label.description, !about.isEmpty {
                  Text(about).font(.caption).foregroundStyle(Palette.dim).lineLimit(2)
                }
              }

              Spacer()

              if labels.picks.busy.contains(label.name) {
                MascotDashes(color: Palette.accent)
              } else if labels.picks.picked.contains(label.name) {
                Image(systemName: "checkmark").foregroundStyle(Palette.accent)
              }
            }
          }
          .disabled(labels.picks.busy.contains(label.name))
          .accessibilityAddTraits(labels.picks.picked.contains(label.name) ? .isSelected : [])
        }
        .listRowBackground(Palette.panel)
      }
      .scrollContentBackground(.hidden)
      .scrollEdgeFades()
      .navigationTitle("Labels")
      .inlineBarTitle()
      .searchBar { SearchField("Filter labels", text: Bindable(labels.picks).query) }
      .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
      .overlay {
        if labels.all.value != nil, labels.shown.isEmpty {
          ContentUnavailableView("No label matches", systemImage: "tag")
        } else {
          ResourceStatus(resource: labels.all, failure: "Can't read labels")
        }
      }
      .task { await labels.load(app) }
    }
    .drawer()
    .failureAlert()
  }

  private func toggle(_ label: GithubLabel) async {
    await labels.toggle(label.name, app, changed: changed)
  }
}
