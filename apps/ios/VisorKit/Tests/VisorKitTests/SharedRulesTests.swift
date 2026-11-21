import Foundation
import Testing

@testable import VisorKit

private struct ScheduleCase: Decodable {
  let name: String
  let schedule: Cron.Schedule
  let summary: String
}

@Test func describesSchedulesLikeTypeScript() throws {
  let cases = try sharedFixture("packages/shared/src/cron-schedule.fixtures.json", as: [ScheduleCase].self)

  try #require(!cases.isEmpty)

  for item in cases { #expect(item.schedule.summary == item.summary, "\(item.name)") }
}

private struct UploadCases: Decodable {
  struct Size: Decodable {
    let bytes: Double
    let text: String
  }

  struct List: Decodable {
    let name: String
    let text: String
    let files: [UploadedFile]
    let message: String
  }

  struct Listed: Decodable, Equatable {
    let id: String
    let name: String
    let size: String
    let path: String
  }

  struct Read: Decodable {
    let name: String
    let message: String
    let text: String
    let files: [Listed]
  }

  let sizes: [Size]
  let lists: [List]
  let reads: [Read]
}

@Test func listsUploadsLikeTypeScript() throws {
  let cases = try sharedFixture("packages/shared/src/uploads.fixtures.json", as: UploadCases.self)

  try #require(!cases.sizes.isEmpty && !cases.lists.isEmpty && !cases.reads.isEmpty)

  for item in cases.sizes { #expect(UploadedFile.formatSize(item.bytes) == item.text, "\(item.bytes) bytes") }

  for item in cases.lists { #expect(UploadedFile.withFiles(item.text, item.files) == item.message, "\(item.name)") }

  for item in cases.reads {
    let read = UploadedFile.messageFiles(item.message)
    let files = read.files.map { UploadCases.Listed(id: $0.id, name: $0.name, size: $0.size, path: $0.path) }

    #expect(read.text == item.text, "\(item.name)")
    #expect(files == item.files, "\(item.name)")
  }
}
