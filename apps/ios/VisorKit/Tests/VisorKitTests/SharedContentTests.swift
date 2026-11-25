import CoreGraphics
import Foundation
import ImageIO
import Testing
import UniformTypeIdentifiers

@testable import VisorKit

@Test func aPageSharedSeveralWaysIsOneLinkWithItsTitle() {
  var content = SharedContent()
  let page = URL(string: "https://github.com/acme/app/issues/88")!

  content.add(link: page)
  content.add(text: "  https://github.com/acme/app/issues/88\n")
  content.add(link: page, title: "Checkout hangs on Safari 27")

  #expect(content.links == [SharedLink(url: page, title: "Checkout hangs on Safari 27")])
  #expect(content.texts.isEmpty)
  #expect(content.links[0].label == "Checkout hangs on Safari 27")
  #expect(SharedLink(url: page, title: nil).label == "github.com/acme/app/issues/88")
}

@Test func textStaysTextUnlessItsOnlyAnAddress() {
  var content = SharedContent()

  content.add(text: "Look at https://example.com later")
  content.add(text: "Look at https://example.com later")
  content.add(text: "   ")
  content.add(text: "mailto:owner@example.com")
  content.add(text: "https://owner:secret@example.com")
  content.add(link: URL(string: "file:///tmp/notes.txt")!)

  #expect(content.links.isEmpty)
  #expect(
    content.texts == [
      "Look at https://example.com later", "mailto:owner@example.com", "https://owner:secret@example.com",
      "file:///tmp/notes.txt",
    ])
}

@Test func theMessageSaysWhatToDoThenWhatWasShared() {
  var content = SharedContent()

  content.add(link: URL(string: "https://example.com/a")!, title: "A page")
  content.add(text: "A quote from it")

  let file = UploadedFile(
    id: "0123456789abcdef0123456789abcdef", name: "report.pdf", size: 2048,
    path: "/home/visor/uploads/0123456789abcdef0123456789abcdef/report.pdf")

  #expect(
    content.message(task: " Summarize this ", files: [file])
      == "Summarize this\n\nA page\nhttps://example.com/a\n\nA quote from it\n\n📎 report.pdf (2.0 KB) /home/visor/uploads/0123456789abcdef0123456789abcdef/report.pdf"
  )
  #expect(SharedContent().message(task: "") == "")
}

@Test func aPullRequestOrJiraIssueIsLinked() throws {
  var pull = SharedContent()

  pull.add(link: URL(string: "https://example.com")!)
  pull.add(link: URL(string: "https://github.com/acme/app/pull/12")!)

  #expect(pull.chatLinks?.pullRequest == "https://github.com/acme/app/pull/12")

  var tab = SharedContent()

  tab.add(link: URL(string: "https://github.com/acme/app/pull/12/files?diff=split#top")!)

  #expect(tab.chatLinks == NewChatLinks(tickets: [], pulls: ["https://github.com/acme/app/pull/12"]))

  var issue = SharedContent()

  issue.add(link: URL(string: "https://example.atlassian.net/browse/TEST-428")!)

  #expect(issue.chatLinks?.linkedTicket?.key == "TEST-428")

  var page = SharedContent()

  page.add(link: URL(string: "https://github.com/acme/app/issues/88")!)

  #expect(page.chatLinks == nil)
}

@Test func aTodoIsTitledByWhatToDoOrWhatWasShared() throws {
  var content = SharedContent()

  content.add(link: URL(string: "https://example.com/a")!, title: "A page")
  content.add(text: "First line\nSecond line")

  let typed = try #require(content.todo(task: "Read this", project: "/code/acme"))

  #expect(typed.title == "Read this")
  #expect(typed.notes == "First line\nSecond line")
  #expect(typed.urls == ["https://example.com/a"])
  #expect(typed.project == "/code/acme")
  #expect(content.todo(task: "")?.title == "A page")

  var text = SharedContent()

  text.add(text: "\nBuy milk\nand eggs")

  #expect(text.todo(task: "")?.title == "Buy milk")
  #expect(text.todo(task: "")?.urls == nil)
  #expect(SharedContent().todo(task: "  ") == nil)

  let body = String(decoding: try JSONEncoder().encode(text.todo(task: "")), as: UTF8.self)

  #expect(!body.contains("urls") && !body.contains("project"))
}

@Test func anUploadBodyIsTheJSONTheRouteTakes() throws {
  let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)

  try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)

  defer { try? FileManager.default.removeItem(at: folder) }

  // Larger than one piece and not a multiple of three, so the pieces have to join.
  let bytes = Data((0..<(800 * 1024 + 1)).map { UInt8($0 % 251) })
  let contents = folder.appending(path: "in.bin")
  let body = folder.appending(path: "body.json")

  try bytes.write(to: contents)
  try UploadedFile.writeUploadBody(name: #"a "quoted" name.bin"#, contents: contents, to: body)

  let decoded = try JSONDecoder().decode([String: String].self, from: Data(contentsOf: body))

  #expect(decoded["name"] == #"a "quoted" name.bin"#)
  #expect(decoded["data"].flatMap { Data(base64Encoded: $0) } == bytes)

  // A terminal's upload says so, which the route reads to keep it apart.
  struct Marked: Decodable {
    let terminal: Bool?
    let data: String
  }

  try UploadedFile.writeUploadBody(name: "photo-1.jpg", contents: contents, terminal: true, to: body)
  #expect(try JSONDecoder().decode(Marked.self, from: Data(contentsOf: body)).terminal == true)
}

@Test func aLargePictureShrinksToFitTheServer() throws {
  let large = try #require(picture(width: 4000, height: 3000))
  let attachment = try #require(ImageAttachment.shrunk(large))
  let data = try #require(Data(base64Encoded: attachment.data))
  let shrunk = try #require(CGImageSourceCreateWithData(data as CFData, nil))
  let properties = try #require(CGImageSourceCopyPropertiesAtIndex(shrunk, 0, nil) as? [CFString: Any])

  #expect(attachment.mimeType == "image/jpeg")
  #expect(attachment.data.count <= AttachmentLimits.server.imageLength)
  #expect(properties[kCGImagePropertyPixelWidth] as? Int == ImageAttachment.longestSide)
  #expect(properties[kCGImagePropertyPixelHeight] as? Int == 1536)
}

private func picture(width: Int, height: Int) -> CGImageSource? {
  guard
    let context = CGContext(
      data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
  else { return nil }

  context.setFillColor(CGColor(red: 0.3, green: 0.8, blue: 0.7, alpha: 1))
  context.fill(CGRect(x: 0, y: 0, width: width, height: height))

  guard let image = context.makeImage() else { return nil }

  let data = NSMutableData()

  guard let destination = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil) else {
    return nil
  }

  CGImageDestinationAddImage(destination, image, nil)

  return CGImageDestinationFinalize(destination) ? CGImageSourceCreateWithData(data, nil) : nil
}
