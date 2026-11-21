import SwiftUI
import VisorKit

/// Every calendar Visor shows, Visor's own, Home Assistant's and Google's, as an agenda under a week
/// strip. Visor's events open to change; the others open to read.
struct CalendarView: View {
  @Environment(AppModel.self) private var app
  @State private var agenda: [Occurrence] = []
  @State private var problems: [String] = []
  @State private var loaded = false
  @State private var selected = Calendar.current.startOfDay(for: .now)
  @State private var showing: Occurrence?
  @State private var creating = false

  private static let days = 14

  var body: some View {
    ScrollViewReader { proxy in
      List {
        Section { weekStrip(proxy) }
          .listRowBackground(Color.clear)
          .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))

        ForEach(problems, id: \.self) { problem in
          Label(problem, systemImage: "exclamationmark.triangle").font(.subheadline).foregroundStyle(Palette.yellow)
            .listRowBackground(Palette.panel)
        }

        ForEach(days, id: \.self) { day in
          let events = agenda.filter { $0.on(day) }

          Section {
            if events.isEmpty {
              Text("Nothing on").font(.subheadline).foregroundStyle(Palette.dim)
            } else {
              ForEach(events) { event in
                Button {
                  showing = event
                } label: {
                  EventRow(event: event, day: day)
                }
              }
            }
          } header: {
            Text(heading(day)).foregroundStyle(Calendar.current.isDateInToday(day) ? Palette.accent : Palette.muted)
          }
          .id(day)
          .listRowBackground(Palette.panel)
        }
      }
      .scrollContentBackground(.hidden)
      .background(Palette.bg)
    }
    .navigationTitle("Calendar")
    .toolbarTitleDisplayMode(.large)
    .paletteButton()
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        Button("New event", systemImage: "plus") { creating = true }
      }
    }
    .overlay { if !loaded { ProgressView() } }
    .task { await load() }
    .refreshable { await load() }
    .sheet(item: $showing) { EventSheet(event: $0) { Task { await load() } }.failureAlert() }
    .sheet(isPresented: $creating) {
      EventEditor(event: nil, day: selected) { Task { await load() } }.failureAlert()
    }
  }

  private var days: [Date] {
    let today = Calendar.current.startOfDay(for: .now)

    return (0..<Self.days).compactMap { Calendar.current.date(byAdding: .day, value: $0, to: today) }
  }

  // A week at a time, a dot under each day with something on, the chosen one lit.
  private func weekStrip(_ proxy: ScrollViewProxy) -> some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 6) {
        ForEach(days, id: \.self) { day in
          let chosen = Calendar.current.isDate(day, inSameDayAs: selected)

          Button {
            selected = day
            withAnimation(.snappy) { proxy.scrollTo(day, anchor: .top) }
          } label: {
            VStack(spacing: 4) {
              Text(day.formatted(.dateTime.weekday(.narrow))).font(.caption2).foregroundStyle(Palette.dim)
              Text(day.formatted(.dateTime.day())).font(.mono(17, weight: chosen ? .bold : .regular))
                .foregroundStyle(chosen ? Palette.onAccent : Palette.text)
                .frame(width: 36, height: 36)
                .background(chosen ? Palette.accent : .clear, in: .circle)
              Circle().fill(agenda.contains { $0.on(day) } ? Palette.accent : .clear).frame(width: 5, height: 5)
            }
            .frame(width: 44)
          }
          .buttonStyle(.plain)
        }
      }
      .padding(.horizontal, 16)
    }
  }

  private func heading(_ day: Date) -> String {
    let calendar = Calendar.current

    if calendar.isDateInToday(day) { return "Today" }

    if calendar.isDateInTomorrow(day) { return "Tomorrow" }

    return day.formatted(.dateTime.weekday(.wide).month().day())
  }

  private func load() async {
    guard let client = app.client else { return }

    let start = days.first ?? .now
    let end = Calendar.current.date(byAdding: .day, value: Self.days, to: start) ?? .now
    let zone = TimeZone.current.identifier.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "UTC"
    let path = "/api/calendar/sources?start=\(Self.date(start))&end=\(Self.date(end))&timeZone=\(zone)"

    do {
      let sources = try await client.get(path, as: CalendarSources.self)

      agenda = Occurrence.all(sources)
      problems = [sources.homeError, sources.googleError].compactMap { $0 }
    } catch {
      problems = [error.localizedDescription]
    }

    loaded = true
  }

  static func date(_ day: Date) -> String {
    let parts = Calendar.current.dateComponents([.year, .month, .day], from: day)

    return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
  }
}

/// An event in the agenda: its time, a bar in its calendar's colour, its title and where.
struct EventRow: View {
  let event: Occurrence
  let day: Date

  var body: some View {
    HStack(spacing: 12) {
      RoundedRectangle(cornerRadius: 2).fill(EventRow.tint(event)).frame(width: 4, height: 38)

      VStack(alignment: .leading, spacing: 2) {
        Text(event.title).foregroundStyle(Palette.text).lineLimit(2)
        Text([event.calendarName, event.location].compactMap { $0 }.joined(separator: " · "))
          .font(.caption).foregroundStyle(Palette.dim).lineLimit(1)
      }

      Spacer(minLength: 8)

      Text(when).font(.mono(12)).foregroundStyle(Palette.muted).multilineTextAlignment(.trailing)
    }
  }

  private var when: String {
    if event.allDay { return "All day" }

    return event.start.formatted(date: .omitted, time: .shortened)
  }

  static func tint(_ event: Occurrence) -> Color {
    switch event.source {
    case .visor: Palette.accent
    case .home: Palette.blue
    case .google: Palette.purple
    }
  }
}
