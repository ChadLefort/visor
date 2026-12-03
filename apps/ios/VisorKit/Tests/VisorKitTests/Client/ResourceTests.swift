import Foundation
import Testing

@testable import VisorKit

@MainActor
private let client = VisorClient(server: Server(origin: URL(string: "https://glados.aperture.example")!), cookie: nil)

@MainActor
@Test func aFailedReadKeepsWhatWasShownAndSaysWhy() async {
  let resource = Resource<Int>()

  await resource.load(client) { _ in 1 }
  await resource.load(client) { _ in throw VisorError(status: 500, message: "Turret malfunction") }

  #expect(resource.value == 1)
  #expect(resource.problem?.contains("Turret malfunction") == true)

  await resource.load(client) { _ in 2 }

  #expect(resource.value == 2 && resource.problem == nil)
}

@MainActor
@Test func aReadAskedForAgainBeforeThePauseNeverRuns() async {
  let resource = Resource<Int>()
  var reads = 0
  let waiting = Task {
    await resource.load(after: .seconds(60), client) { _ in
      reads += 1
      return reads
    }
  }

  waiting.cancel()
  await waiting.value

  #expect(reads == 0 && resource.value == nil)
}

@MainActor
@Test func aPollReadsUntilItsToldToStop() async {
  let resource = Resource<Int>()
  var reads = 0

  await resource.poll(client, every: .zero, while: reads < 3) { _ in
    reads += 1

    return reads
  }

  #expect(reads == 3 && resource.value == 3)
}

@MainActor
@Test func aPollWithSomethingToShowWaitsBeforeItsFirstRead() async {
  let resource = Resource<Int>()
  var reads = 0

  resource.set(0)
  await resource.poll(client, every: .zero, while: false) { _ in
    reads += 1

    return reads
  }

  #expect(reads == 0)
}
