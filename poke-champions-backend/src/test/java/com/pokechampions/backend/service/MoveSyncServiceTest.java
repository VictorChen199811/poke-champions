package com.pokechampions.backend.service;

import org.jsoup.Jsoup;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

class MoveSyncServiceTest {

    @Test
    void extractsOnlyMoveRowsFromPokemonDetailTable() {
        var service = new MoveSyncService(null, null, null, null);
        var document = Jsoup.parse("""
                <h2>Palafin Moves and Learnset</h2>
                <table>
                  <tr><th>Move</th><th>Type</th><th>Cat</th><th>Pow</th><th>Acc</th><th>PP</th></tr>
                  <tr><td>Jet Punch</td><td>Water</td><td>Physical</td><td>60</td><td>100</td><td>16</td></tr>
                  <tr data-group-id="1"><td colspan="6">Description row is not a move.</td></tr>
                  <tr><td>Protect</td><td>Normal</td><td>Status</td><td>-</td><td>-</td><td>8</td></tr>
                </table>
                <table><tr><th>Ability</th></tr><tr><td>Zero to Hero</td></tr></table>
                """);

        assertEquals(List.of("Jet Punch", "Protect"), service.parseMoveNamesFromPokemonDetail(document));
    }
}
