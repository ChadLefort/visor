import Foundation
import Testing

@testable import VisorKit

@Test func readsEveryCalendarIntoOneAgenda() throws {
  let sources = try JSONDecoder().decode(
    CalendarSources.self,
    from: Data(
      #"{"events":[{"title":"Chamber review","body":"","time":{"kind":"timed","start":"2026-11-20T20:00:00.000Z","end":"2026-11-20T21:00:00.000Z","timeZone":"America/Chicago"},"id":"event-1","revision":0,"createdAt":"x","updatedAt":"x"}],"home":[{"id":"h1","calendar":{"id":"calendar.releases","name":"Releases"},"title":"Go/no-go","reminder":"30m","time":{"kind":"timed","start":"2026-11-20T18:00:00.000Z","end":"2026-11-20T18:30:00.000Z"}}],"google":[{"id":"g1","calendar":{"id":"a","name":"Visor agent"},"title":"Renew the certificate","time":{"kind":"all-day","startDate":"2026-11-22","endDate":"2026-11-23"}}],"reminder":"10m"}"#
        .utf8))
  let agenda = Occurrence.all(sources)

  #expect(agenda.map(\.title) == ["Go/no-go", "Chamber review", "Renew the certificate"])
  #expect(agenda.last?.allDay == true)
  #expect(agenda.first?.calendarName == "Releases")
  #expect(agenda.map { $0.reminder?.short } == ["30m", nil, nil])
}
