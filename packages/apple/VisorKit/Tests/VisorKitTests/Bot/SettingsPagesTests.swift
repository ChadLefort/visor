import Foundation
import Testing

@testable import VisorKit

enum CapturedSettingsPage: String, CaseIterable {
  case heartbeat
  case homeAssistant = "home-assistant"
  case memory

  func decode() throws {
    let data = try fixture("\(rawValue).json")

    switch self {
    case .heartbeat: _ = try JSONDecoder().decode(Heartbeat.self, from: data)
    case .homeAssistant: _ = try JSONDecoder().decode(Connector.Settings.self, from: data)
    case .memory: _ = try JSONDecoder().decode(MemoryFiles.self, from: data)
    }
  }
}

@Test(arguments: CapturedSettingsPage.allCases)
func aCapturedSettingsPageDecodes(_ page: CapturedSettingsPage) throws {
  try page.decode()
}

@Test func readsTheDemoCronsInWords() throws {
  let dashboard = try JSONDecoder().decode(Dashboard.self, from: fixture("dashboard.json"))
  let briefing = try #require(dashboard.crons?.first { $0.name == "Morning briefing" })

  #expect(briefing.nextRun != nil)
  #expect(!briefing.summary.isEmpty)
}

@Test func readsEachPersonaFileAndItsLimit() throws {
  let memory = try JSONDecoder().decode(MemoryFiles.self, from: fixture("memory.json"))

  #expect(!memory.text(.soul).isEmpty)
  #expect(memory.limit(.soul) == 8000)
}

@Test func readsWhatSavingAPersonaFileAnswers() throws {
  let saved = try decoded(#"{"soul":"Be kind","memory":"","user":""}"#, as: MemoryFiles.self)

  #expect(saved.text(.soul) == "Be kind")
}
