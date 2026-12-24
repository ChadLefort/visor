import SwiftUI
import VisorKit

struct HomeCardView: View {
  let card: HomeCard
  @State private var size = CGSize.zero

  var body: some View {
    Group {
      switch card.kind {
      case .needs: NeedsYouCard()
      case .today: TodayCard()
      case .todos: TodosCard()
      case .working: WorkingCard()
      case .weather: WeatherCard(shows: card.shows)
      case .clock: ClockCard()
      case .server: ServerCard(system: card.system)
      case .containers: ContainersCard()
      }
    }
    .environment(\.homeCardRows, card.box?.h ?? 6)
    .environment(\.homeCardRoom, size.height > 0 ? HomeRoom.room(size.height) : HomeRoom.height(card.box?.h ?? 6))
    .onGeometryChange(for: CGSize.self) {
      $0.size
    } action: {
      size = $0
    }
  }
}

private struct NeedsYouCard: View {
  @Environment(AppModel.self) private var app
  @Environment(\.homeCardRoom) private var room
  @State private var listing = false

  var body: some View {
    let needs = app.live.needs.rows
    let shown = needs.prefix(HomeRoom.fits(HomeRoom.tall, in: room))

    HomeCardFrame(kind: .needs) {
      if needs.count > shown.count {
        Button("All \(needs.count)") { listing.toggle() }
          .buttonStyle(.plain)
          .foregroundStyle(Palette.accent)
          .pointerStyle(.link)
          .fixedSize()
          .anchoredPopover(isPresented: $listing, arrowEdge: .bottom) {
            NeedsPopover(rows: needs) { listing = false }
          }
      }
    } content: {
      if let problem = app.live.needsProblem {
        HomeEmpty(symbol: "exclamationmark.triangle", title: "Can't read what needs you", detail: problem)
      } else if !app.live.needsLoaded {
        VStack(spacing: HomeRoom.gap) {
          ForEach(0..<HomeRoom.fits(HomeRoom.tall, in: room), id: \.self) { index in
            NeedCardRow(row: GhostSamples.needs[index % GhostSamples.needs.count])
              .ghostRow(index, label: "Loading what needs you")
          }
        }
      } else if needs.isEmpty {
        HomeEmpty(symbol: "checkmark.shield", title: "All clear", detail: "Nothing needs you right now.")
      } else {
        VStack(spacing: HomeRoom.gap) {
          ForEach(shown) { NeedCardRow(row: $0) }
        }
      }
    }
  }
}

private struct NeedCardRow: View {
  @Environment(AppModel.self) private var app
  let row: NeedRow

  var body: some View {
    Button {
      app.showNeed(row)
    } label: {
      Group {
        if row.approval == nil {
          ViewThatFits(in: .horizontal) {
            line.frame(height: HomeRoom.row)
            stacked
          }
        } else {
          stacked
        }
      }
      .padding(.horizontal, HomeRoom.side)
    }
    .buttonStyle(HoverRowStyle())
    .overlay(alignment: .trailing) { start.padding(.trailing, HomeRoom.side) }
    .padding(.horizontal, -HomeRoom.side)
    .needMenu(row)
  }

  private var line: some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
      NeedIcon(row: row)
      title.fixedSize()
      Spacer(minLength: Space.sm)
      metaText.fixedSize()
      badge
    }
  }

  private var stacked: some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
      NeedIcon(row: row)

      VStack(alignment: .leading, spacing: 2) {
        title
        metaText
      }
      .lineLimit(1)
      .frame(maxWidth: .infinity, alignment: .leading)

      badge
      start.hidden()
    }
    .frame(height: HomeRoom.tall)
  }

  private var title: some View {
    let action = row.needAction.map { Text("\($0) ").fontWeight(.semibold) } ?? Text(verbatim: "")

    return Text("\(action)\(row.title)").font(.system(size: HomeRoom.text)).foregroundStyle(Palette.text)
  }

  private var metaText: some View { Text(meta).font(.mono(HomeRoom.detail)).foregroundStyle(Palette.dim) }

  @ViewBuilder private var badge: some View {
    if let instance = row.instance { InstanceBadge(instance: instance, size: 18) }
  }

  private var meta: String {
    row.conversation == nil && row.linkedKey == nil
      ? row.ref ?? row.detail : [row.detail, row.ref].compactMap { $0 }.joined(separator: " · ")
  }

  @ViewBuilder private var start: some View {
    if let approval = row.approval {
      Button(approval.label) { app.act(approval, on: row) }
        .buttonStyle(.plain)
        .font(.system(size: HomeRoom.detail))
        .foregroundStyle(Palette.accent)
        .pointerStyle(.link)
        .fixedSize()
    }
  }
}

private struct TodayCard: View {
  @Environment(AppModel.self) private var app
  @ShownDashboard private var dashboard
  @Environment(\.homeCardRoom) private var room

  private static let mostCrons = 2

  var body: some View {
    let archived = dashboard?.archivedCronsToday() ?? []

    HomeCardFrame(kind: .today) {
      HomeCardLink(label: "Calendar", route: .calendar)
    } content: {
      TimelineView(.everyMinute) { context in
        switch app.homeSources.today(dashboard, live: app.live, now: context.date) {
        case .events(let left):
          rows(left, archived: archived, now: context.date)
        case .unreadable(let problem):
          HomeEmpty(symbol: "exclamationmark.triangle", title: "Can't read your calendar", detail: problem)
        case .reading:
          VStack(spacing: HomeRoom.gap) {
            ForEach(Array(GhostSamples.events.enumerated()), id: \.offset) { index, event in
              TodayRow(event: event) {}.ghostRow(index, label: "Loading today")
            }
          }
        }
      }
    }
    .task(id: archived) {
      for query in ChatsService.archived(keys: archived) { await app.queries[query].load() }
    }
  }

  private func rows(_ left: [Occurrence], archived: [String], now: Date) -> some View {
    let fits = HomeRoom.fits(HomeRoom.row, in: room)
    let found = ChatsService.archived(keys: archived).flatMap { app.queries[$0].value ?? [] }
    let crons = (dashboard?.finishedCrons(archived: found, now: now) ?? [])
      .prefix(max(0, min(Self.mostCrons, left.isEmpty ? fits : fits - 1)))

    return VStack(spacing: HomeRoom.gap) {
      ForEach(left.prefix(fits - crons.count)) { event in
        TodayRow(event: event) { app.show([.calendar]) }
      }

      ForEach(crons) { FinishedCronRow(finished: $0) }

      if left.isEmpty {
        HomeEmpty(
          symbol: "calendar.badge.checkmark", title: "Free for the rest of today",
          detail: "Nothing else on your calendar.")
      }
    }
  }
}

private struct FinishedCronRow: View {
  @Environment(AppModel.self) private var app
  let finished: FinishedCron

  var body: some View {
    HomeRow(title: finished.cron.title, color: Palette.muted) {
      app.showConversation(finished.chat.key)
    } leading: {
      Text("Done").font(.mono(HomeRoom.detail)).foregroundStyle(Palette.dim).lineLimit(1)
        .frame(width: 72, alignment: .leading)
    } trailing: {
    }
  }
}

private struct TodayRow: View {
  let event: Occurrence
  let open: () -> Void

  var body: some View {
    HomeRow(title: event.title, action: open) {
      Text(event.allDay ? "All day" : event.startTime).font(.mono(HomeRoom.detail)).foregroundStyle(Palette.dim)
        .lineLimit(1)
        .frame(width: 72, alignment: .leading)
    } trailing: {
    }
  }
}

private struct TodosCard: View {
  @ShownDashboard private var dashboard
  @Environment(\.homeCardRoom) private var room

  private static let capture: CGFloat = 48

  var body: some View {
    let groups = TodoGroups(dashboard?.todos ?? [])
    let open = groups.today + groups.upcoming.flatMap(\.todos) + groups.someday
    let captures = room >= Self.capture
    let fits = HomeRoom.fits(HomeRoom.todo, in: captures ? room - Self.capture - HomeRoom.space : room)

    HomeCardFrame(kind: .todos) {
      if !open.isEmpty { HomeCardLink(label: "All \(open.count)", route: .todos) }
    } content: {
      VStack(alignment: .leading, spacing: HomeRoom.space) {
        if dashboard == nil {
          VStack(spacing: HomeRoom.gap) {
            ForEach(Array(GhostSamples.todos.prefix(fits).enumerated()), id: \.offset) { index, todo in
              HomeTodoRow(todo: todo, soon: false).ghostRow(index, label: "Loading todos")
            }
          }
        } else if open.isEmpty {
          HomeEmpty(symbol: "checklist", title: "Nothing to do", detail: "Add one below when something comes up.")
        } else {
          VStack(spacing: HomeRoom.gap) {
            ForEach(open.prefix(fits)) { todo in HomeTodoRow(todo: todo, soon: groups.today.contains(todo)) }
          }
        }

        Spacer(minLength: 0)
        if captures { TodoCapture(inset: true).frame(height: Self.capture) }
      }
    }
  }

}

private struct HomeTodoRow: View {
  @Environment(AppModel.self) private var app
  let todo: OwnerTodo
  let soon: Bool
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var deleting = false

  var body: some View {
    HStack(spacing: 0) {
      TodoCheck(todo: todo)

      HomeRow(title: todo.title) {
        app.show([.todos])
      } leading: {
      } trailing: {
        if let due = todo.dueWords { Text(due).foregroundStyle(soon ? Palette.yellow : Palette.dim) }
      }
      .padding(.leading, Space.xs)
    }
    .frame(height: HomeRoom.todo)
    .todoMenu(todo, deleting: $deleting) { app.show([.todos]) }
  }
}

private struct WorkingCard: View {
  @Environment(AppModel.self) private var app
  @ShownDashboard private var dashboard
  @Environment(\.homeCardRoom) private var room

  var body: some View {
    let running = dashboard?.running ?? []
    let fits = HomeRoom.fits(HomeRoom.row, in: room)
    let next = (dashboard?.nextCrons ?? []).prefix(max(0, fits - running.count))

    HomeCardFrame(kind: .working) {
      if running.count > fits { Text("\(running.count) running").foregroundStyle(Palette.muted) }
    } content: {
      if dashboard == nil {
        HomeRowsGhost(label: "Loading what's working", mark: 16)
      } else if running.isEmpty && next.isEmpty {
        HomeEmpty(
          symbol: "waveform.path.ecg", title: "Nothing running",
          detail: "Agents show here while they work, with the crons that run next.")
      } else {
        VStack(spacing: HomeRoom.gap) {
          ForEach(running.prefix(fits)) { item in
            HomeRow(title: item.summary) {
              app.showConversation(item.key)
            } leading: {
              LoadingRing(size: .small)
            } trailing: {
              Text(item.statusLine).foregroundStyle(Palette.accent)
            }
            .itemActions { RunningActions(item: item) }
          }

          ForEach(next) { cron in
            HStack(spacing: Space.sm) {
              Text(cron.nextRunLabel).font(.mono(HomeRoom.detail)).foregroundStyle(Palette.muted).fixedSize()
              Text(cron.title).font(.system(size: HomeRoom.text)).foregroundStyle(Palette.text).lineLimit(1)
              Spacer(minLength: 0)
            }
            .frame(height: HomeRoom.row)
          }
        }
      }
    }
  }
}

private struct ClockCard: View {
  @Environment(\.homeCardRows) private var rows

  var body: some View {
    TimelineView(.everyMinute) { context in
      let time = context.date.formatted(date: .omitted, time: .shortened)

      HomeCardFrame(kind: .clock) {
        if rows == 1 { Text(time).font(.title3.weight(.semibold)).foregroundStyle(Palette.text) }
      } content: {
        VStack(spacing: 2) {
          Text(time).font(.system(size: 28, weight: .semibold)).monospacedDigit().foregroundStyle(Palette.text)
            .contentTransition(.numericText())
          Text(context.date.formatted(.dateTime.weekday(.wide).month(.wide).day())).font(.system(size: 14))
        }
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        .foregroundStyle(Palette.muted)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }
  }
}

struct HomeRowsGhost: View {
  @Environment(\.homeCardRoom) private var room
  let label: String
  var mark: CGFloat?

  var body: some View {
    VStack(spacing: HomeRoom.gap) {
      ForEach(0..<min(5, HomeRoom.fits(HomeRoom.row, in: room)), id: \.self) { index in
        HomeRow(title: GhostSamples.line(index)) {
        } leading: {
          if let mark { Circle().fill(Palette.border).frame(width: mark, height: mark) }
        } trailing: {
          Text("Working")
        }
        .ghostRow(index, label: label)
      }
    }
  }
}
