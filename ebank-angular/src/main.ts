import {bootstrapApplication} from '@angular/platform-browser';
import {provideAppInitializer, inject, provideZoneChangeDetection} from '@angular/core';
import {provideHttpClient, withInterceptors, withXhr} from '@angular/common/http';
import {provideRouter,withInMemoryScrolling, Routes} from '@angular/router';
import {App,Denied,SignIn} from './app/shell';
import {Auth,accueil,guard} from './app/auth';
import {bankAuth} from './app/api';

const routes: Routes = [
  {path:'',pathMatch:'full',canActivate:[accueil],component:SignIn,title:'E-Bank · Accueil'},
  {path:'connexion',component:SignIn,title:'E-Bank · Connexion'},
  {path:'client',canActivate:[guard('CLIENT')],loadComponent:() => import('./app/customer').then(m=>m.CustomerPage),title:'E-Bank · Mes comptes'},
  {path:'client/credits',canActivate:[guard('CLIENT')],loadComponent:() => import('./app/credits').then(m=>m.CreditsPage),title:'E-Bank · Mes crédits'},
  {path:'client/telegram',canActivate:[guard('CLIENT')],loadComponent:() => import('./app/telegram').then(m=>m.TelegramPage),title:'E-Bank · Association Telegram'},
  {path:'conseiller',canActivate:[guard('CONSEILLER')],loadComponent:() => import('./app/advisor').then(m=>m.AdvisorPage),title:'E-Bank · Suivi conseiller'},
  {path:'acces-refuse',component:Denied,title:'E-Bank · Accès refusé'},
  {path:'**',redirectTo:'/'}
];
bootstrapApplication(App,{providers:[
  provideZoneChangeDetection(),provideAppInitializer(() => inject(Auth).init()),
  provideHttpClient(withXhr(), withInterceptors([bankAuth])),
  provideRouter(routes,withInMemoryScrolling({scrollPositionRestoration:'top'}))
]}).catch(() => { document.body.textContent = 'Impossible de démarrer le portail E-Bank.'; });
