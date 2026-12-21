import SwiftUI
import VisorKit

struct LinkedInstancesSection: View {
  nonisolated private enum Ask: Hashable, Identifiable, Sendable {
    case one(String)
    case all

    var id: Self { self }
  }

  let group: [LinkMember]
  let rows: [LinkMember]
  let shown: String?
  let notes: [String: String]?
  let restartable: Set<String>
  let pending: Bool
  let anyAvailable: Bool
  let open: (LinkMember) -> Void
  let restart: ([String]) -> Void
  @State private var asking: Ask?

  private var words: BackendRestart.Words { BackendRestart.words }

  var body: some View {
    Section("Linked instances") {
      ForEach(rows) { instance in
        row(instance)
          .iconSwipeActions(allowsFullSwipe: false) { restartButton(instance).swipe(.run) }
          .contextMenu { restartButton(instance) }
          .confirmationDialog(
            words.confirm(instance.name), isPresented: $asking.presents(.one(instance.url)), titleVisibility: .visible
          ) {
            Button(words.restartOne) { restart([instance.url]) }.accessibilityIdentifier("confirm-restart")
          } message: {
            Text(words.confirmBody)
          }
      }

      if notes != nil {
        Button(pending ? words.restartingAll : words.restartAll) { asking = .all }
          .disabled(pending || !anyAvailable)
          .confirmationDialog(
            group.count > 1 ? words.confirmAll : words.confirm(group.first?.name ?? ""),
            isPresented: $asking.presents(.all),
            titleVisibility: .visible
          ) {
            Button(words.restartAll) { restart(group.map(\.url)) }.accessibilityIdentifier("confirm-restart")
          } message: {
            Text(group.count > 1 ? "\(words.confirmBody)\n\n\(words.confirmAllNote)" : words.confirmBody)
          }
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func row(_ instance: LinkMember) -> some View {
    let here = instance.url == shown
    let host = URL(string: instance.url)?.host() ?? instance.url
    let note = notes?[instance.url]

    return Button {
      if !here { open(instance) }
    } label: {
      HStack(spacing: 12) {
        InstanceBadge(instance: instance, size: 30)

        VStack(alignment: .leading, spacing: 1) {
          Text(instance.name).foregroundStyle(Palette.text)
          Text(note.map { "\(host) · \($0)" } ?? host).font(.caption).foregroundStyle(Palette.dim)
        }

        Spacer()

        if here { Text("Showing").font(.footnote).foregroundStyle(Palette.accent) }
      }
    }
    .accessibilityIdentifier("linked-backend")
    .accessibilityValue(note ?? "")
  }

  @ViewBuilder
  private func restartButton(_ instance: LinkMember) -> some View {
    if notes != nil {
      Button(words.restartOne, systemImage: "arrow.clockwise") { asking = .one(instance.url) }
        .accessibilityLabel("\(words.restartOne) on \(instance.name)")
        .disabled(pending || !restartable.contains(instance.url))
    }
  }
}
