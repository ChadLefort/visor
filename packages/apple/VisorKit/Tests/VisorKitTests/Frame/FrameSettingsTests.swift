import Foundation
import Testing

@testable import VisorKit

@Suite("Frame settings")
struct FrameSettingsTests {
  @Test("Contract loads Frame limits and choices")
  func contractRules() {
    let rules = FrameRules.server

    #expect(rules.pagePath == "/frame/")
    #expect(rules.limits.deviceName > 0)
    #expect(rules.limits.tabs >= 1)
    #expect(rules.brightness.day.min < rules.brightness.day.max)
    #expect(rules.brightness.night.min < rules.brightness.night.max)
    #expect(rules.photoSeconds.min < rules.photoSeconds.max)
    #expect(!rules.photoOrders.isEmpty)
    #expect(rules.idleAfter.choices.contains(rules.idleAfter.default))
    #expect(rules.scales.contains("standard"))
    #expect(rules.photoFits.contains("fit"))
  }

  @Test("FrameSettingsUpdate encodes explicit null for clearing photo source and omits untouched fields")
  func encodesPhotoSourceClear() throws {
    let data = try JSONEncoder().encode(FrameSettingsUpdate(source: .clear))
    let object = try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])

    #expect(object.count == 1)
    #expect(object["source"] is NSNull)
  }

  @Test("FrameSettingsUpdate encodes album photo source")
  func encodesAlbumSource() throws {
    let data = try JSONEncoder().encode(FrameSettingsUpdate(source: .set(.album(id: "album-1"))))
    let object = try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
    let source = try #require(object["source"] as? [String: String])

    #expect(source["kind"] == "album")
    #expect(source["id"] == "album-1")
  }

  @Test("FrameFormatting formats clocks, idle intervals, and update refusals")
  func formattingAndRefusal() {
    #expect(FrameFormatting.clockMinutes("22:30") == 22 * 60 + 30)
    #expect(FrameFormatting.clockTime(minutes: 22 * 60 + 30) == "22:30")
    #expect(FrameFormatting.clockLabel("22:00") == "10 PM")
    #expect(FrameFormatting.clockLabel("07:30") == "7:30 AM")
    #expect(FrameFormatting.idleLabel(0) == "Never")
    #expect(FrameFormatting.idleLabel(30) == "30 s")
    #expect(FrameFormatting.idleLabel(120) == "2 min")

    let app = FrameApp(
      versionCode: 20300, versionName: "2.0.300", size: 2_000_000,
      sha256: String(repeating: "a", count: 64), signer: String(repeating: "b", count: 64),
      uploadedAt: "2026-03-03T10:00:00Z")

    let online = FrameDevice(
      id: "1", name: "Wall frame", model: "PF1007L", app: "2.0.200", build: 20200,
      signer: app.signer, trust: "authority", update: nil, online: true, showing: "home",
      pairedAt: "2026-02-23T10:00:00Z", seenAt: nil)

    #expect(FrameFormatting.updateRefusal(device: online, app: app) == nil)
    #expect(FrameFormatting.updateRefusal(device: online, app: nil) != nil)

    let sameBuild = FrameDevice(
      id: "2", name: "Same", model: nil, app: "2.0.300", build: 20300,
      signer: app.signer, trust: "authority", update: nil, online: true, showing: "idle",
      pairedAt: "2026-02-23T10:00:00Z", seenAt: nil)

    #expect(FrameFormatting.updateRefusal(device: sameBuild, app: app, reinstall: false) != nil)
    #expect(FrameFormatting.updateRefusal(device: sameBuild, app: app, reinstall: true) == nil)
  }

  @Test("GithubRepositoryFilter reads shared contract choices")
  func githubRepositories() {
    let choices = GithubRepositoryFilter.choices

    #expect(choices.first == .all)
    #expect(choices.contains(.mine))
    #expect(choices.contains(.organizations))
    #expect(GithubRepositoryFilter.from(setting: nil) == .all)
    #expect(GithubRepositoryFilter.from(setting: "mine") == .mine)
    #expect(GithubRepositoryFilter.all.settingValue == nil)
    #expect(GithubRepositoryFilter.organizations.settingValue == "organizations")
  }
}
