import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { Init1735689600000 } from '../migrations/0001-init';
import { AppConfig } from './config.service';

export default new DataSource({ ...AppConfig.typeorm, migrations: [Init1735689600000] });
