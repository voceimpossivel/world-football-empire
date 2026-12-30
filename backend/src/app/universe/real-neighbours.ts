import { regulations } from '../../modules/competitions/contract.ts';
import type { NamePool } from './names.ts';

const w = (s: string): string[] => s.trim().split(/\s+/);
/** Nome da liga no jogo e quanto rende um clube de lá perto de um brasileiro de mesma reputação. É estimativa nossa, sem fonte: só ordena os países. */
const ABOUT: Readonly<Record<string, { title: string; secondTitle?: string; wealth: number }>> = {
  ARG: { title: 'Primera División da Argentina', secondTitle: 'Primera Nacional da Argentina', wealth: .6 }, URU: { title: 'Liga AUF do Uruguai', secondTitle: 'Segunda División do Uruguai', wealth: .4 }, CHI: { title: 'Liga de Primera do Chile', secondTitle: 'Liga de Ascenso do Chile', wealth: .55 },
  COL: { title: 'Liga DIMAYOR da Colômbia', secondTitle: 'Torneo DIMAYOR da Colômbia', wealth: .5 }, ECU: { title: 'LigaPro Serie A do Equador', secondTitle: 'LigaPro Serie B do Equador', wealth: .5 }, PER: { title: 'Liga 1 do Peru', secondTitle: 'Liga 2 do Peru', wealth: .45 },
  PAR: { title: 'Copa de Primera do Paraguai', secondTitle: 'División Intermedia do Paraguai', wealth: .45 }, BOL: { title: 'División Profesional da Bolívia', wealth: .35 }, VEN: { title: 'Liga FUTVE da Venezuela', wealth: .35 },
};
/** A primeira divisão dos outros nove países da Conmebol, e a segunda de alguns, com clubes do catálogo e elencos inventados. */
export const NEIGHBOURS = regulations.SOUTH_AMERICA.map((n) => ({ ...n, ...ABOUT[n.code]! }));

/** Nomes comuns nos países de língua espanhola, para atletas e treinadores inventados. */
export const SPANISH: NamePool = {
  given: w(`Juan José Luis Carlos Diego Matías Santiago Nicolás Agustín Facundo Lucas Franco Gonzalo Joaquín Tomás Ignacio Rodrigo Sebastián Cristian Martín Pablo Federico Maximiliano Emiliano
    Gabriel Leandro Ezequiel Mauro Ramiro Iván Kevin Brian Alan Jonathan Fernando Marcelo Gustavo Rafael Andrés Felipe Camilo Julián Esteban Mateo Daniel David Alejandro Jhon Yerson Edwin Wilmer
    Jefferson Duván Cristhian Óscar Víctor Hugo Jorge Miguel Ángel Eduardo Ricardo Mario Roberto Raúl César Álvaro Bruno Renzo Piero Paolo Christian Renato Aldair Jairo Moisés Byron Michael
    Anderson Pedro Francisco Javier Enzo Thiago Valentín Lautaro Benjamín Vicente Claudio Patricio Bastián Ariel Blas Derlis Óliver Richard Robert Adalberto Saúl Erwin Ronaldo Rudy Leonel
    Darwin Yeferson Jesús Salomón Eduard Freddy Manuel Alexis Marcos Guillermo Abel Damián Hernán Lisandro Braian Nahuel Fabricio`),
  family: w(`González Rodríguez Gómez Fernández López Díaz Martínez Pérez García Sánchez Romero Sosa Torres Álvarez Ruiz Ramírez Flores Benítez Acosta Medina Herrera Aguirre Giménez Gutiérrez
    Pereyra Rojas Molina Castro Ortiz Silva Núñez Luna Juárez Cabrera Ríos Morales Godoy Moreno Ferreyra Domínguez Carrizo Peralta Castillo Ledesma Quiroga Vega Vera Muñoz Ojeda Ponce Villalba
    Cardozo Navarro Coronel Vázquez Ramos Vargas Cáceres Arias Figueroa Córdoba Correa Maldonado Paz Rivero Miranda Farías Roldán Méndez Guzmán Agüero Hernández Lucero Cruz Páez Escobar Mendoza
    Barrios Bustos Ávila Ayala Blanco Soria Maidana Acuña Leiva Duarte Moyano Campos Soto Martín Valdez Bravo Chávez Velázquez Olivera Toledo Franco Mansilla Contreras Sepúlveda Espinoza
    Fuentes Araya Tapia Valenzuela Bustamante Reyes Pizarro Saavedra Quispe Mamani Condori Choque Zambrano Cedeño Quiñónez Caicedo Mina Angulo Mosquera Palacios Murillo Restrepo Ospina Giraldo
    Zapata Cuesta Asprilla Hurtado Valencia Arboleda Ovelar Riveros Samudio Rolón Amarilla Colmán Galeano Insfrán Báez Cuevas Huamán Yotún Advíncula Paredes Carrillo Zegarra Rondón Machís
    Guerra Añor Osorio Savarino Colina Moncada Chirinos Pernía Terán Suárez Arancibia Vaca Justiniano Saucedo Melgar Roca Cuéllar`),
};
