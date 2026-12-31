import { readFileSync } from 'node:fs';
import { regulations } from '../../modules/competitions/contract.ts';
import type { NamePool } from './names.ts';
import { SPANISH } from './real-neighbours.ts';

const w = (s: string): string[] => s.trim().split(/\s+/);

/** Nomes comuns de cada país, só para atletas e treinadores inventados. */
export const ENGLISH: NamePool = {
  given: w(`Jack Harry George Oliver James William Thomas Charlie Jacob Joshua Daniel Samuel Joseph Alfie Lewis Luke Matthew Callum Ryan Connor Adam Ben Nathan Jake Liam Kieran Reece Tyler Jordan
    Aaron Dominic Lee Craig Scott Kyle Jamie Dean Ashley Bradley Curtis Elliot Freddie Archie Toby Max Louis Theo Owen Rhys Dylan Marcus Isaac Ethan Mason Finley Harvey Leon Andre Michael
    Robert Stephen Patrick Conor Declan Sean Gareth Aidan Stuart Ross Gary`),
  family: w(`Smith Jones Taylor Brown Williams Wilson Johnson Davies Patel Robinson Wright Thompson Evans Walker White Roberts Green Hall Wood Jackson Clarke Clark Harrison Scott Cooper King Davis
    Harris Baker Martin Morris James Morgan Allen Moore Parker Edwards Phillips Watson Bennett Young Turner Hughes Lee Hill Cook Shaw Carter Bailey Murphy Miller Cox Richardson Marshall Anderson
    Simpson Ellis Collins Bell Webb Rogers Stevens Hunt Palmer Mills Holmes Barnes Knight Matthews Chapman Butler Russell Fisher Barker Stone Lloyd Dixon Pearson Harvey Fletcher Graham Howard
    Andrews Reynolds Ford Hamilton Grant Mason Hudson Spencer Gibson Payne Hawkins Arnold Burton Lawson Wallace Ferguson Reid Duncan Sutton Bradley Carr Osborne Walsh Doyle Byrne Kelly Nolan`),
};
export const ITALIAN: NamePool = {
  given: w(`Francesco Alessandro Andrea Matteo Lorenzo Mattia Gabriele Davide Riccardo Federico Luca Marco Giuseppe Antonio Simone Tommaso Giovanni Edoardo Pietro Nicolò Filippo Stefano Daniele
    Alessio Michele Giacomo Emanuele Samuele Leonardo Cristian Salvatore Vincenzo Roberto Paolo Fabio Claudio Manuel Diego Jacopo Raffaele Domenico Gianluca Enrico Alberto Massimo Nicola Dario
    Valerio Mirko Umberto Ettore Elia Gianmarco Luigi Angelo Carlo Giulio Kevin Christian Sergio`),
  family: w(`Rossi Russo Ferrari Esposito Bianchi Romano Colombo Ricci Marino Greco Bruno Gallo Conti Costa Giordano Mancini Rizzo Lombardi Moretti Barbieri Fontana Santoro Mariani Rinaldi Caruso
    Ferrara Galli Martini Leone Longo Gentile Martinelli Vitale Lombardo Serra Coppola Marchetti Parisi Villa Conte Ferraro Fabbri Bianco Marini Grasso Valentini Messina Sala Gatti Pellegrini
    Palumbo Sanna Farina Rizzi Monti Cattaneo Morelli Amato Silvestri Mazza Testa Grassi Pellegrino Carbone Giuliani Benedetti Barone Rossetti Caputo Montanari Guerra Palmieri Bernardi Martino
    Fiore Ferretti Bellini Basile Riva Donati Piras Vitali Battaglia Sartori Neri Costantini Milani Pagano Ruggiero Sorrentino Orlando Damico Negri Mantovani`),
};
export const GERMAN: NamePool = {
  given: w(`Leon Lukas Jonas Finn Paul Felix Maximilian Tim Niklas Julian Jan Luca Fabian Philipp Moritz Simon David Alexander Tobias Florian Sebastian Daniel Marcel Dennis Kevin Patrick Christian
    Marvin Dominik Nico Robin Jannik Marius Lennart Erik Tom Max Ben Noah Elias Jakob Anton Emil Oskar Johannes Benedikt Matthias Stefan Michael Andreas Thomas Markus Lars Sven Timo Marco Kai Nils
    Hendrik Malte Mario Emre Can Deniz`),
  family: w(`Müller Schmidt Schneider Fischer Weber Meyer Wagner Becker Schulz Hoffmann Schäfer Koch Bauer Richter Klein Wolf Schröder Neumann Schwarz Zimmermann Braun Krüger Hofmann Hartmann Lange
    Schmitt Werner Krause Meier Lehmann Schmid Schulze Maier Köhler Herrmann König Walter Mayer Huber Kaiser Fuchs Peters Lang Scholz Möller Weiß Jung Hahn Schubert Vogel Friedrich Keller Günther
    Frank Berger Winkler Roth Beck Lorenz Baumann Franke Albrecht Schuster Simon Ludwig Böhm Winter Kraus Martin Schumacher Krämer Vogt Stein Jäger Otto Sommer Groß Seidel Heinrich Brandt Haas
    Schreiber Graf Dietrich Ziegler Kuhn Kühn Pohl Engel Horn Busch Bergmann Thomas Voigt Sauer Arnold Pfeiffer Yılmaz Kaya Demir Şahin`),
};
export const FRENCH: NamePool = {
  given: w(`Lucas Hugo Théo Enzo Louis Nathan Gabriel Arthur Jules Léo Raphaël Adam Maxime Antoine Alexandre Thomas Clément Mathis Romain Baptiste Quentin Valentin Kylian Axel Dylan Kevin Florian
    Julien Nicolas Pierre Paul Victor Simon Tom Noah Ethan Yanis Rayan Mehdi Karim Ibrahim Moussa Mamadou Ousmane Boubacar Abdoulaye Jordan Loïc Anthony Jérémy Adrien Guillaume Benjamin Bastien
    Corentin Damien Alexis Samuel Rémi Vincent Mathieu Sébastien Olivier Franck`),
  family: w(`Martin Bernard Dubois Thomas Robert Richard Petit Durand Leroy Moreau Simon Laurent Lefebvre Michel Garcia David Bertrand Roux Vincent Fournier Morel Girard André Lefèvre Mercier Dupont
    Lambert Bonnet François Martinez Legrand Garnier Faure Rousseau Blanc Guérin Müller Henry Roussel Nicolas Perrin Morin Mathieu Clément Gauthier Dumont Lopez Fontaine Chevalier Robin Masson
    Sanchez Gérard Nguyen Boyer Denis Lemaire Duval Joly Gautier Roger Roche Roy Noël Meyer Lucas Meunier Jean Perez Marchand Dufour Blanchard Marie Barbier Brun Dumas Brunet Schmitt Leroux Colas
    Diallo Traoré Coulibaly Diarra Camara Koné Touré Cissé Keita Sissoko Ndiaye Diop Fofana Bamba Benali Haddad Mansouri`),
};
const PORTUGUESE: NamePool = {
  given: w(`João Rodrigo Francisco Martim Tiago Diogo Gonçalo Pedro Miguel Tomás Afonso Duarte Guilherme Rafael Bernardo Gabriel Santiago Salvador Lucas Vasco Henrique Simão Nuno Rui Ricardo André
    Bruno Fábio Hugo Luís Paulo Carlos Jorge José António Manuel Daniel David Filipe Sérgio Renato Rúben Alexandre Leandro Hélder Nélson Marco Vítor Ivo Dinis Xavier Edgar Telmo Joel Samuel
    Cristiano Eduardo Leonel Danilo Fernando`),
  family: w(`Silva Santos Ferreira Pereira Oliveira Costa Rodrigues Martins Jesus Sousa Fernandes Gonçalves Gomes Lopes Marques Alves Almeida Ribeiro Pinto Carvalho Teixeira Moreira Correia Mendes
    Nunes Soares Vieira Monteiro Cardoso Rocha Raposo Neves Coelho Cruz Cunha Pires Ramos Reis Simões Antunes Matos Fonseca Machado Araújo Barbosa Tavares Lourenço Castro Figueiredo Azevedo
    Freitas Magalhães Henriques Lima Guerreiro Batista Pinheiro Faria Miranda Barros Morais Nogueira Esteves Anjos Baptista Campos Mota Andrade Brito Sá Nascimento Leite Abreu Borges Melo Vaz
    Pinho Vicente Gaspar Assunção Maia Moura Valente Carneiro Garcia Neto Amaral Branco Leal Pacheco Macedo Paiva Amorim Torres Domingues`),
};
export const DUTCH: NamePool = {
  given: w(`Daan Sem Lucas Levi Finn Milan Bram Thijs Jesse Luuk Lars Tim Thomas Ruben Stijn Sven Niels Jasper Jelle Joost Koen Rick Robin Bas Wouter Maarten Pieter Jeroen Mark Dennis Kevin
    Joey Mitchell Calvin Quincy Jordy Danny Roy Tom Max Mats Gijs Teun Cas Siem Dirk Hendrik Willem Jan Kees Sander Martijn Mees Noah Julian Xander Jayden Justin Dylan Rens Guus Boaz Tijn`),
  family: ['de Jong', 'Jansen', 'de Vries', 'van den Berg', 'van Dijk', 'Bakker', 'Janssen', 'Visser', 'Smit', 'Meijer', 'de Boer', 'Mulder', 'de Groot', 'Bos', 'Vos', 'Peters', 'Hendriks', 'van Leeuwen', 'Dekker',
    'Brouwer', 'de Wit', 'Dijkstra', 'Smits', 'de Graaf', 'van der Meer', 'van der Linden', 'Kok', 'Jacobs', 'de Haan', 'Vermeulen', 'van den Heuvel', 'van der Veen', 'van den Broek', 'de Bruijn', 'de Bruin',
    'van der Heijden', 'Schouten', 'van Beek', 'Willems', 'van Vliet', 'Hoekstra', 'Maas', 'Verhoeven', 'Koster', 'van Dam', 'van der Wal', 'Prins', 'Blom', 'Huisman', 'Peeters', 'Kuipers', 'van Veen', 'Kuiper',
    'Veenstra', 'Kramer', 'van den Brink', 'Scholten', 'van Wijk', 'Postma', 'Martens', 'Vink', 'de Ruiter', 'Timmermans', 'Groen', 'Gerritsen', 'Jonker', 'van Loon', 'Boer', 'van der Velde', 'Willemsen', 'Smeets',
    'de Lange', 'de Vos', 'Bosch', 'van Dongen', 'Schipper', 'de Koning', 'van der Laan', 'Koning', 'van der Velden', 'Driessen', 'van Doorn', 'Hermans', 'Evers', 'van den Bosch', 'van der Meulen', 'Hofman',
    'Bosman', 'Wolters', 'Sanders', 'Mol', 'Kuijpers', 'Molenaar', 'van de Ven', 'Molen', 'Pinas', 'Winter', 'Promes', 'Kromo'],
};

/** Nome no jogo e quanto rende um clube de lá perto de um brasileiro de mesma reputação. A renda é estimativa nossa: só ordena os países pela receita das ligas. */
const ABOUT: Readonly<Record<string, { titles: readonly [string, string, ...string[]]; wealth: number; names: NamePool }>> = {
  ENG: { titles: ['Premier League', 'EFL Championship', 'EFL League One', 'EFL League Two'], wealth: 3, names: ENGLISH }, ESP: { titles: ['La Liga', 'Segunda División da Espanha', 'Primera Federación'], wealth: 2, names: SPANISH },
  ITA: { titles: ['Serie A da Itália', 'Serie B da Itália', 'Serie C da Itália'], wealth: 1.8, names: ITALIAN }, GER: { titles: ['Bundesliga', '2. Bundesliga', '3. Liga'], wealth: 2, names: GERMAN },
  FRA: { titles: ['Ligue 1', 'Ligue 2', 'Ligue 3'], wealth: 1.5, names: FRENCH }, POR: { titles: ['Primeira Liga de Portugal', 'Liga Portugal 2', 'Liga 3'], wealth: 1, names: PORTUGUESE },
  NED: { titles: ['Eredivisie', 'Eerste Divisie'], wealth: 1, names: DUTCH },
};
/** Placares de 2026–27 já disputados quando o mundo nasce, pelos identificadores do catálogo: [mandante, visitante, gols, gols]. */
export interface Results { country: string; readOn: string; sources: string[]; competitions: { competition: string; season: number; results: [string, string, number, number][]; /** Pontos perdidos. */ deductions?: [string, number][] }[] }
export const resultsOf = (code: string): Results => JSON.parse(readFileSync(new URL(`./clubs/results/${code}.json`, import.meta.url), 'utf8')) as Results;

/** Quem ainda estava em cada copa nacional, pelo nome dela e pelo caminho de entrada. */
const alive = (JSON.parse(readFileSync(new URL('./clubs/results/cups-2027.json', import.meta.url), 'utf8')) as { cups: Record<string, Record<string, string[]>> }).cups;
export const cupsOf = (code: string) => regulations.EUROPE_CUPS.filter((c) => c.code === code).map((c) => ({ regulation: c.now, pools: alive[c.now.name]! }));
export const EUROPE = regulations.EUROPE.map((e) => ({ ...e, ...ABOUT[e.code]!, cups: cupsOf(e.code) }));

/** Países de que o jogo disputa só a primeira divisão. Nomes e renda de cada um ficam com os dos convidados, em real-guests.ts. */
export const SINGLE = regulations.EUROPE_SINGLE.map((e) => ({ ...e, results: resultsOf(e.code), cups: cupsOf(e.code) }));

/** Os torneios da Uefa em andamento: placares da fase de liga e os jogos que faltavam, por rodada. */
export const UEFA = (JSON.parse(readFileSync(new URL('./clubs/results/uefa-2027.json', import.meta.url), 'utf8')) as { competitions: { competition: string; results: [string, string, number, number][]; fixtures: [string, string][][] }[] }).competitions
  .map((c) => ({ ...c, regulation: regulations.UEFA.find((r) => r.name === c.competition)! }));
