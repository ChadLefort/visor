import Testing

@testable import VisorKit

@Test func aContainersOwnIdTellsItFromItsName() throws {
  let container = try decoded(
    #"{"id":"a71a50000002","name":"immich-server","cpu":7.2,"memory":1394606080}"#, as: ServerContainer.self)

  #expect(container.containerId == "a71a50000002")
}
