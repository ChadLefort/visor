import SwiftUI
import VisorKit

/// A linked instance in a list: its name, and whether it answered with what it has on now.
struct LinkedInstanceRow: View {
  let instance: LinkMember
  let now: LinkedNow?

  var body: some View {
    HStack(spacing: 12) {
      TintedIcon(symbol: "desktopcomputer", tint: tint)

      VStack(alignment: .leading, spacing: 1) {
        Text(instance.name).foregroundStyle(Palette.text)
        Text(status).font(.caption).foregroundStyle(now?.error == nil ? Palette.dim : Palette.red).lineLimit(1)
      }

      Spacer(minLength: 0)

      if let count = waiting, count > 0 {
        Text("\(count)").font(.subheadline.monospacedDigit()).foregroundStyle(Palette.yellow)
      }
    }
  }

  private var tint: Color { instance.color.flatMap { Color(hexString: $0) } ?? Palette.cyan }

  private var waiting: Int? {
    now?.items.filter { $0.status == .approval || $0.status == .blocked || $0.question != nil }.count
  }

  private var status: String {
    guard let now else { return "Checking" }

    if let error = now.error { return error }

    let working = now.items.filter { $0.status == .running }.count

    return working == 0 ? "Online" : "Online · \(working) working"
  }
}

/// One linked item as the web's sidebar shows it: its status, key and summary.
struct LinkedItemRow: View {
  let item: LinkedItem

  var body: some View {
    HStack(spacing: 10) {
      StatusIcon(
        status: item.status, question: item.question != nil, unseen: item.unseenCompletion == true, chat: item.isChat)

      if !item.isChat { Text(item.key).font(.mono(14)).foregroundStyle(Palette.dim) }

      Text(item.summary).foregroundStyle(Palette.text).lineLimit(1)

      Spacer(minLength: 0)
    }
  }
}

/// A linked instance's page: what it has on now, opened there, and why it didn't answer when it doesn't.
struct LinkedInstanceView: View {
  @Environment(AppModel.self) private var app
  let instance: LinkMember

  var body: some View {
    let now = app.linked(instance)

    List {
      if let error = now?.error {
        Section {
          Label(error, systemImage: "exclamationmark.triangle").foregroundStyle(Palette.yellow)
        }
        .listRowBackground(Palette.panel)
      }

      if let items = now?.items, !items.isEmpty {
        Section("On now") {
          ForEach(items) { item in
            Button {
              app.openLinked(item, on: instance)
            } label: {
              LinkedItemRow(item: item)
            }
            .accessibilityIdentifier("linked-item")
          }
        }
        .listRowBackground(Palette.panel)
      }
    }
    .scrollContentBackground(.hidden)
    .background(Palette.bg)
    .navigationTitle(instance.name)
    .paletteButton()
    .toolbarTitleDisplayMode(.large)
    .refreshable { await app.loadLinked() }
    .overlay {
      if now == nil {
        ProgressView()
      } else if now?.items.isEmpty == true, now?.error == nil {
        ContentUnavailableView(
          "Nothing on", systemImage: "checkmark.circle",
          description: Text("\(instance.name) has nothing waiting on you or working."))
      }
    }
  }
}
