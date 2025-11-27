import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { initUser, updateUser } from '../../utils/db.js';

export const meta = {
  name: 'mines',
  description: 'Igraj Mines - pronađi blago, izbjegni bombe'
};

export async function execute(message, args) {
  const user = initUser(message.author.id);
  let bet = args[0];
  const mineCount = parseInt(args[1]) || 3;

  if (!bet) {
    return message.reply('❌ Koristi: `-mines <bet|all|half> [broj mina 3-11]`');
  }

  if (bet === 'all') bet = user.cash;
  else if (bet === 'half') bet = Math.floor(user.cash / 2);
  else bet = parseInt(bet);

  if (isNaN(bet) || bet <= 0) return message.reply('❌ Unesite validan ulog!');
  if (bet > user.cash) return message.reply('❌ Nemate toliko novca!');
  if (mineCount < 3 || mineCount > 11) return message.reply('❌ Broj mina mora biti između 3 i 11!');

  user.cash -= bet;
  updateUser(message.author.id, user);

  const TOTAL_FIELDS = 12; // 3 reda x 4 = 12 polja
  const mines = new Set();
  while (mines.size < mineCount) {
    mines.add(Math.floor(Math.random() * TOTAL_FIELDS));
  }

  const revealed = new Set();
  let gameOver = false;

  const createBoard = () => {
    const rows = [];
    
    // 3 reda po 4 dugmeta = 12 ukupno
    for (let i = 0; i < 3; i++) {
      const row = new ActionRowBuilder();
      for (let j = 0; j < 4; j++) {
        const index = i * 4 + j;
        
        let style = ButtonStyle.Secondary;
        let label = '?';

        // Ako je igra gotova, otkrij sve bombe
        if (gameOver && mines.has(index)) {
          style = ButtonStyle.Danger;
          label = '💣';
        }
        // Ako je polje revealed
        else if (revealed.has(index)) {
          if (mines.has(index)) {
            style = ButtonStyle.Danger;
            label = '💣';
          } else {
            style = ButtonStyle.Success;
            label = '✓';
          }
        }

        row.addComponents(
          new ButtonBuilder()
            .setCustomId(`mine_${index}`)
            .setLabel(label)
            .setStyle(style)
            .setDisabled(gameOver || revealed.has(index))
        );
      }
      rows.push(row);
    }

    // 4. red - Cashout i Exit dugmići
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('mine_cashout')
          .setLabel('💰 Cashout')
          .setStyle(ButtonStyle.Success)
          .setDisabled(gameOver || revealed.size === 0),
        new ButtonBuilder()
          .setCustomId('mine_exit')
          .setLabel('❌ Exit')
          .setStyle(ButtonStyle.Danger)
          .setDisabled(gameOver)
      )
    );

    return rows;
  };

  const updateEmbed = () => {
    // POBOLJŠAN MULTIPLIKATOR - zavisi od broja mina
    const baseMultiplier = 0.15 + (mineCount * 0.05); // Više mina = veći multiplikator
    const multiplier = (1 + (revealed.size * baseMultiplier)).toFixed(2);
    const currentWinnings = Math.floor(bet * multiplier);

    return new EmbedBuilder()
      .setColor(0x2596BE)
      .setTitle(`⛏️ Mines - Ulog: ${bet}`)
      .addFields(
        { name: '🎮 Otkriveno', value: `${revealed.size}/${TOTAL_FIELDS - mineCount}`, inline: true },
        { name: '💣 Mina', value: `${mineCount}`, inline: true },
        { name: '📊 Multiplikator', value: `${multiplier}x`, inline: true },
        { name: '💰 Moguća nagrada', value: `${currentWinnings}`, inline: false }
      )
      .setFooter({ text: `Više mina = veći rizik = veći profit!` });
  };

  const msg = await message.reply({
    embeds: [updateEmbed()],
    components: createBoard()
  });

  const collector = msg.createMessageComponentCollector({ time: 300000 });

  collector.on('collect', async (interaction) => {
    // Provera vlasništva
    if (interaction.user.id !== message.author.id) {
      return interaction.reply({ content: '❌ Ovo nije tvoja igra!', ephemeral: true });
    }

    // KRITIČNO: Ako je igra već gotova, ignoriši
    if (gameOver) {
      return;
    }

    const customId = interaction.customId;

    // ========== KLIK NA POLJE ==========
    if (customId.startsWith('mine_')) {
      const index = parseInt(customId.split('_')[1]);

      // Pogodak bombe
      if (mines.has(index)) {
        gameOver = true;
        revealed.add(index);
        
        const loseEmbed = new EmbedBuilder()
          .setColor(0xE74C3C)
          .setTitle('💥 Pogodio Si Bombu!')
          .setDescription(`Izgubio si **$${bet}**`)
          .addFields(
            { name: '💵 Nova gotovina', value: `$${user.cash.toLocaleString()}`, inline: false }
          );

        await interaction.update({
          embeds: [loseEmbed],
          components: createBoard()
        });
        
        collector.stop();
        return;
      }

      // Pronašao blago
      revealed.add(index);
      const multiplier = (1 + (revealed.size * 0.15)).toFixed(2);

      await interaction.update({
        embeds: [updateEmbed()],
        components: createBoard()
      });
      return;
    }

    // ========== CASHOUT ==========
    if (customId === 'mine_cashout') {
      gameOver = true;
      
      const multiplier = (1 + (revealed.size * 0.15)).toFixed(2);
      const winnings = Math.floor(bet * multiplier);
      const profit = winnings - bet;
      
      user.cash += winnings;
      updateUser(message.author.id, user);

      const winEmbed = new EmbedBuilder()
        .setColor(0x2ECC71)
        .setTitle('🎉 Uspješan Cashout!')
        .setDescription(`Zaradio si **$${profit}**!`)
        .addFields(
          { name: '💰 Ukupna isplata', value: `$${winnings}`, inline: true },
          { name: '📊 Profit', value: `+$${profit}`, inline: true },
          { name: '💵 Nova gotovina', value: `$${user.cash.toLocaleString()}`, inline: false }
        );

      await interaction.update({
        embeds: [winEmbed],
        components: createBoard()
      });
      
      collector.stop();
      return;
    }

    // ========== EXIT ==========
    if (customId === 'mine_exit') {
      gameOver = true;
      
      const exitEmbed = new EmbedBuilder()
        .setColor(0xF1C40F)
        .setTitle('❌ Napustio Si Igru')
        .setDescription(`Izgubio si **$${bet}**\nOdustao si od igre.`);

      await interaction.update({
        embeds: [exitEmbed],
        components: createBoard()
      });
      
      collector.stop();
      return;
    }
  });
}