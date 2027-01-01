import SwiftUI
import VisorKit

struct ConversationRowLabel: View {
  let item: Ticket
  var trailing: String?
  var icon: String?
  var status: String?

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      ConversationRow(item: item, trailing: trailing, icon: icon)

      if let status {
        Text(status).font(.caption).foregroundStyle(Palette.dim).padding(.leading, 30)
      }
    }
  }
}

struct ConversationCardRow<Label: View>: View {
  @Environment(AppModel.self) private var app
  @AppStorage("conversations.runs") private var unfolded = RunFolds()
  let item: Ticket
  let list: ConversationList
  @Binding var picked: Set<String>
  var places: RowPlaces?
  var nests = false
  @ViewBuilder let label: Label

  var body: some View {
    if app.selecting == list {
      let chosen = picked.contains(item.key)

      Button {
        if chosen { picked.remove(item.key) } else { picked.insert(item.key) }
      } label: {
        HStack(spacing: 12) {
          Image(systemName: chosen ? "checkmark.circle.fill" : "circle")
            .font(.title3)
            .foregroundStyle(chosen ? Palette.accent : Palette.dim)
          label
        }
      }
      .buttonStyle(CardRowStyle())
      .accessibilityAddTraits(chosen ? .isSelected : [])
      .conversationMenu(item)
    } else {
      let here = nests ? app.dashboard?.runs(of: item.key) ?? [] : []
      let elsewhere = nests ? item.runs ?? [] : []
      let open = item.unfoldsRuns(here, chosen: unfolded[item.key], open: nil)
      let pill = RunsPill(marks: here.map(\.runMark) + elsewhere.map(\.mark), open: open) {
        withAnimation(.snappy) { unfolded[item.key] = !open }
      }
      let count = here.count + elsewhere.count

      NavigationLink(value: Route.conversation(item.key)) {
        HStack(spacing: 10) {
          label
          if count > 0 { pill.hidden().frame(height: 26) }
        }
      }
      .buttonStyle(CardRowStyle())
      .overlay(alignment: .trailing) {
        if count > 0 { pill.padding(.trailing, 16) }
      }
      .conversationMenu(item, swipes: list, steps: places?.steps(item.key) ?? [])
      .rowReorderable(item, places)

      if open {
        ForEach(Array(here.enumerated()), id: \.element.key) { at, run in
          NavigationLink(value: Route.conversation(run.key)) {
            RunRowLabel(mark: run.runMark, title: run.summary, provider: run.provider).padding(
              .leading, ConversationRow.inset - 16)
          }
          .buttonStyle(CardRowStyle())
          .runLine(at, of: count)
          .conversationMenu(run, swipes: list)
        }

        ForEach(Array(elsewhere.enumerated()), id: \.element.key) { at, run in
          Button {
            if let page = SidebarTarget.run(run).page { app.open(page) }
          } label: {
            RunRowLabel(mark: run.mark, title: run.title, provider: run.provider).padding(
              .leading, ConversationRow.inset - 16)
          }
          .buttonStyle(CardRowStyle())
          .runLine(here.count + at, of: count)
        }
      }
    }
  }
}

extension View {
  fileprivate func runLine(_ at: Int, of count: Int) -> some View {
    overlay(alignment: .leading) {
      NestLine(first: at == 0, last: at == count - 1).padding(.leading, 26).allowsHitTesting(false)
    }
  }
}
