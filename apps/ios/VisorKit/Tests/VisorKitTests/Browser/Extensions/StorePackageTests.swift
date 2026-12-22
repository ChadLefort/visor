import Foundation
import Testing

@testable import VisorKit

struct StorePackageTests {
  private let store: StoreFixture
  private let archive = Data("PK the extension".utf8)

  init() throws { store = try StoreFixture() }

  private func open(_ file: Data, of id: String? = nil) throws -> StorePackage {
    try StorePackage(file, of: id ?? store.id, publisher: store.google)
  }

  @Test func whatTheStoreSignedOpens() throws {
    let package = try open(try store.file(archive))

    #expect(package.archive == archive)
    #expect(package.key == store.key)
  }

  @Test func aChangedFileIsRefused() throws {
    let file = try store.file(Data("PK something else".utf8), signing: archive)

    #expect(throws: StorePackage.Damage.signature) { try open(file) }
  }

  @Test func bothItsMakerAndTheStoreHaveToSign() throws {
    let unpublished = try store.file(archive, published: false)
    let unowned = try store.file(archive, owned: false)
    let elsewhere = try store.file(archive)

    #expect(throws: StorePackage.Damage.signature) { try open(unpublished) }
    #expect(throws: StorePackage.Damage.signature) { try open(unowned) }
    #expect(throws: StorePackage.Damage.signature) { try StorePackage(elsewhere, of: store.id) }
  }

  @Test func anotherExtensionThanAskedForIsRefused() throws {
    let file = try store.file(archive)

    #expect(throws: StorePackage.Damage.otherExtension) { try open(file, of: StoreExtension.ublock) }
  }

  @Test func aFileThatIsNoPackageIsRefused() throws {
    let file = try store.file(archive)

    for broken in [Data(), Data("<html>Not found</html>".utf8), file.prefix(40), archive] {
      #expect(throws: StorePackage.Damage.format) { try open(broken) }
    }
  }
}
